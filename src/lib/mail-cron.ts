import "server-only";
import { dailyLimit, enqueueEmails, PRIORITY, queueRow, type EnqueueInput, type QueuedAttachment } from "@/lib/email-queue";
import { pendingDigestEmail } from "@/lib/email-templates";
import { describeSmtpError } from "@/lib/mail-health";
import { sendMail, type MailAttachment } from "@/lib/mailer";
import { createAdminClient } from "@/lib/supabase/server";

const BATCH = 50;
/** Hour (Dhaka, 0–23) after which the daily approver digest is queued. */
const digestHour = () => {
  const h = Number(process.env.DIGEST_HOUR_DHAKA);
  return Number.isInteger(h) && h >= 0 && h <= 23 ? h : 9;
};

type Row = { id: number; priority: number; send_after: string; to_address: string; subject: string; html: string; text: string | null; attachments: QueuedAttachment[] };

export type DrainResult = { claimed: number; sent: number; failed: number; digest: number };

/**
 * Drain one batch of the email queue (called every 10 minutes by the cron
 * route). Also queues the daily pending-applications digest for approvers,
 * once per Dhaka day after DIGEST_HOUR_DHAKA (default 9).
 */
export async function drainQueue(): Promise<DrainResult> {
  const admin = createAdminClient();
  let digest = 0;
  try {
    digest = await maybeQueueDigest(admin);
  } catch (e) {
    console.error("[mail-cron] digest failed:", e instanceof Error ? e.message : e);
  }

  const { data, error } = await admin.rpc("claim_email_batch", { p_daily_limit: dailyLimit(), p_max: BATCH });
  if (error) throw new Error(`[mail-cron] claim failed: ${error.message}`);
  // UPDATE … RETURNING has no order: send highest priority first.
  const rows = ((data ?? []) as Row[]).sort((a, b) => b.priority - a.priority || a.send_after.localeCompare(b.send_after) || a.id - b.id);
  let sent = 0, failed = 0;
  for (const m of rows) {
    let err: string | null = null;
    try {
      const attachments = await loadAttachments(admin, m.attachments ?? []);
      await sendMail({ to: m.to_address, subject: m.subject, html: m.html, text: m.text ?? undefined, attachments });
      sent++;
    } catch (e) {
      err = describeSmtpError(e); // code + server reply + hint, shown on /admin/settings
      failed++;
      console.error(`[mail-cron] #${m.id} failed:`, err);
    }
    const { error: finErr } = await admin.rpc("finish_email", { p_id: m.id, p_error: err });
    if (finErr) console.error(`[mail-cron] #${m.id} finish failed:`, finErr.message);
  }
  return { claimed: rows.length, sent, failed, digest };
}

export type SendNowResult =
  | { status: "sent"; id: number }
  | { status: "queued"; id: number; reason: "daily_limit" | "send_failed"; error?: string };

/**
 * Send one email right away (secret key, server side; callers check
 * permissions), recorded in email_queue like any other mail so the daily limit,
 * the admin's delivery stats and the resend rate check all see it. If Gmail
 * fails or today's limit is used up, the row stays pending and the cron job
 * retries it (finish_email: after 5, then 30 minutes; three attempts).
 */
export async function sendNowOrQueue(item: EnqueueInput): Promise<SendNowResult> {
  const admin = createAdminClient();
  const { data: sentToday, error: qErr } = await admin.rpc("email_sent_today");
  const underLimit = !qErr && Number(sentToday ?? 0) < dailyLimit();
  const { data, error } = await admin.from("email_queue")
    .insert({ ...queueRow(item), ...(underLimit ? { status: "sending", attempts: 1, locked_at: new Date().toISOString() } : {}) })
    .select("id").single();
  if (error || !data) throw new Error(`[mail] couldn't record the email: ${error?.message ?? "no row"}`);
  const id = Number(data.id);
  if (!underLimit) return { status: "queued", id, reason: "daily_limit" };

  let err: string | null = null;
  try {
    const attachments = await loadAttachments(admin, item.attachments ?? []);
    await sendMail({ to: item.to, subject: item.subject, html: item.html, text: item.text ?? undefined, attachments });
  } catch (e) {
    err = describeSmtpError(e);
    console.error(`[mail] immediate send #${id} failed (queued for retry):`, err);
  }
  const { error: finErr } = await admin.rpc("finish_email", { p_id: id, p_error: err });
  if (finErr) console.error(`[mail] #${id} finish failed:`, finErr.message);
  return err ? { status: "queued", id, reason: "send_failed", error: err } : { status: "sent", id };
}

async function loadAttachments(admin: ReturnType<typeof createAdminClient>, list: QueuedAttachment[]): Promise<MailAttachment[]> {
  const out: MailAttachment[] = [];
  for (const a of list) {
    const { data, error } = await admin.storage.from(a.bucket).download(a.path);
    if (error || !data) throw new Error(`attachment ${a.bucket}/${a.path} missing: ${error?.message ?? "no data"}`);
    out.push({ filename: a.filename, contentType: a.contentType, content: Buffer.from(await data.arrayBuffer()) });
  }
  return out;
}

const dhakaHour = () => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", hour: "2-digit", hourCycle: "h23" }).format(new Date()));

async function maybeQueueDigest(admin: ReturnType<typeof createAdminClient>): Promise<number> {
  if (dhakaHour() < digestHour()) return 0;
  const { data: dayStart } = await admin.rpc("dhaka_day_start");
  const { count } = await admin.from("email_queue").select("id", { count: "exact", head: true }).eq("kind", "digest").gte("created_at", dayStart as string);
  if ((count ?? 0) > 0) return 0;

  const { data: pending, error } = await admin
    .from("members")
    .select("id, student_id, bkash_trxid, fee_amount, created_at")
    .eq("status", "pending")
    .order("created_at");
  if (error) throw new Error(error.message);
  if (!pending?.length) return 0;

  const ids = pending.map((p) => p.id as string);
  const trx = pending.map((p) => p.bkash_trxid as string);
  const [{ data: names }, { data: sameTrx }, { data: settings }, { data: recipients }] = await Promise.all([
    admin.from("profiles").select("id, full_name").in("id", ids),
    admin.from("members").select("id, bkash_trxid").in("bkash_trxid", trx),
    admin.from("site_settings").select("membership_fee").maybeSingle(),
    admin.rpc("permission_holder_emails", { p_permission: "members.approve" }),
  ]);
  const fee = (settings?.membership_fee as number | undefined) ?? 205;
  const nameOf = new Map((names ?? []).map((n) => [n.id as string, n.full_name as string | null]));
  const rows = pending.map((p) => ({
    name: nameOf.get(p.id as string) ?? null,
    studentId: p.student_id as string,
    trxid: p.bkash_trxid as string,
    amount: p.fee_amount as number,
    submittedAt: p.created_at as string,
    flagged: (p.fee_amount as number) < fee || (sameTrx ?? []).some((o) => o.bkash_trxid === p.bkash_trxid && o.id !== p.id),
  }));
  const content = pendingDigestEmail({ rows, fee });
  const to = ((recipients ?? []) as { email: string }[]).map((r) => r.email).filter(Boolean);
  return enqueueEmails(to.map((email) => ({ ...content, to: email, kind: "digest" as const, priority: PRIORITY.digest })));
}

/**
 * Development only: send what's queued right away instead of waiting for the
 * cron job (e.g. the welcome email after an approval). Does nothing in
 * production, where pg_cron drains the queue every 10 minutes.
 */
export async function sendQueuedNowInDev(): Promise<DrainResult | null> {
  if (process.env.NODE_ENV !== "development") return null;
  try {
    const r = await drainQueue();
    console.log(`[mail-cron] dev send: sent ${r.sent}, failed ${r.failed}`);
    return r;
  } catch (e) {
    console.error("[mail-cron] dev send failed:", e instanceof Error ? e.message : e);
    return null;
  }
}

/** How the dev-mode send went, for action messages ("sent" / "couldn't be sent …" / "queued"). */
export function devSendNote(r: DrainResult | null): string {
  if (!r) return "queued";
  return r.failed ? "couldn't be sent (see Admin → Settings for the SMTP error; it will retry)" : r.sent ? "sent" : "queued";
}
