import "server-only";
import { dailyLimit, queueRow, type EnqueueInput, type QueuedAttachment } from "@/lib/email-queue";
import { describeSmtpError, smtpOutcomeUnknown } from "@/lib/mail-health";
import { sendMail, type MailAttachment } from "@/lib/mailer";
import { createAdminClient } from "@/lib/supabase/server";

const BATCH = 50;
type Row = { id: number; kind: string; priority: number; send_after: string; to_address: string; subject: string; html: string; text: string | null; attachments: QueuedAttachment[] };

export type DrainResult = { claimed: number; sent: number; failed: number };

/**
 * Drain one batch of the email queue (called every 10 minutes by the cron
 * route). Approvers are no longer emailed about new applications: they see
 * the Approvals badge in the dashboard instead (approvals_badge(), 029).
 */
export async function drainQueue(): Promise<DrainResult> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("claim_email_batch", { p_daily_limit: dailyLimit(), p_max: BATCH });
  if (error) throw new Error(`[mail-cron] claim failed: ${error.message}`);
  // UPDATE … RETURNING has no order: send highest priority first.
  const rows = ((data ?? []) as Row[]).sort((a, b) => b.priority - a.priority || a.send_after.localeCompare(b.send_after) || a.id - b.id);
  let sent = 0, failed = 0;
  for (const m of rows) {
    let err: string | null = null;
    // Thank-you emails must never arrive twice (032): mark the row just before SMTP, and don't
    // retry when the connection failed after sending began (Gmail may have taken the message).
    const once = m.kind === "thank_you";
    if (once) {
      const { data: mine, error: beginErr } = await admin.rpc("begin_email", { p_id: m.id });
      if (beginErr || !mine) { console.error(`[mail-cron] #${m.id} not started:`, beginErr?.message ?? "another run has it"); continue; }
    }
    try {
      const attachments = await loadAttachments(admin, m.attachments ?? []);
      await sendMail({ to: m.to_address, subject: m.subject, html: m.html, text: m.text ?? undefined, attachments, once });
      sent++;
    } catch (e) {
      err = describeSmtpError(e); // code + server reply + hint, shown on /admin/settings
      failed++;
      console.error(`[mail-cron] #${m.id} failed:`, err);
      if (once && smtpOutcomeUnknown(e)) {
        const { error: unkErr } = await admin.rpc("finish_email_unknown", { p_id: m.id, p_error: err });
        if (unkErr) console.error(`[mail-cron] #${m.id} finish failed:`, unkErr.message);
        continue;
      }
    }
    const { error: finErr } = await admin.rpc("finish_email", { p_id: m.id, p_error: err });
    if (finErr) console.error(`[mail-cron] #${m.id} finish failed:`, finErr.message);
  }
  return { claimed: rows.length, sent, failed };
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
