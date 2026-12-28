"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { friendlyDbError, type ActionResult } from "@/lib/action-result";
import { assertAccess } from "@/lib/auth";
import { cleanEmailHtml } from "@/lib/email-html";
import { PRIORITY } from "@/lib/email-queue";
import { sendNowOrQueue } from "@/lib/mail-cron";
import { createAdminClient } from "@/lib/supabase/server";
import { canReceive, loadThankYou, renderFor } from "@/lib/thank-you";
import { MAX_HTML_BYTES } from "@/lib/thank-you-template";

/** Thank-you email for one dismissed committee. Super admins only (checked here and in the database). */
const isId = (v: unknown): v is string => z.guid().safeParse(v).success;
const GONE = "This committee was restored or no longer exists.";
const refresh = (id: string) => revalidatePath(`/admin/committee/past/${id}`);

export async function saveThankYouSubject(committeeId: string, subject: string): Promise<ActionResult> {
  const { user } = await assertAccess({ superAdmin: true });
  const s = String(subject).replace(/\s+/g, " ").trim();
  if (!isId(committeeId)) return { ok: false, message: GONE };
  if (!s || s.length > 200) return { ok: false, message: "Enter a subject of up to 200 characters." };
  const { error } = await createAdminClient().rpc("save_thank_you", { p_actor: user.id, p_committee: committeeId, p_subject: s });
  if (error) return { ok: false, message: friendlyDbError(error) };
  refresh(committeeId);
  return { ok: true, message: "Subject saved." };
}

export async function uploadThankYouHtml(committeeId: string, form: FormData): Promise<ActionResult> {
  const { user } = await assertAccess({ superAdmin: true });
  if (!isId(committeeId)) return { ok: false, message: GONE };
  const file = form.get("file");
  if (!(file instanceof File) || !/\.html?$/i.test(file.name)) return { ok: false, message: "Choose an .html file." };
  if (file.size > MAX_HTML_BYTES) return { ok: false, message: "That file is larger than 500 KB." };
  let source: string;
  try {
    source = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    return { ok: false, message: "The file isn't UTF-8 text. Save it as UTF-8 and upload it again." };
  }
  const clean = cleanEmailHtml(source);
  if (!clean.text && !/<img\b[^>]*\ssrc=/i.test(clean.html)) return { ok: false, message: "There is nothing to show in that file after removing unsafe parts." };
  const { error } = await createAdminClient().rpc("save_thank_you", {
    p_actor: user.id, p_committee: committeeId, p_html: clean.html, p_text: clean.text, p_file_name: file.name.slice(0, 200), p_warnings: clean.warnings,
  });
  if (error) return { ok: false, message: friendlyDbError(error) };
  refresh(committeeId);
  return { ok: true, message: "File uploaded. Preview it next." };
}

export async function previewThankYou(committeeId: string, personKey: string): Promise<ActionResult<{ subject: string; html: string; version: number }>> {
  const { user } = await assertAccess({ superAdmin: true });
  const t = isId(committeeId) ? await loadThankYou(committeeId) : null;
  if (!t) return { ok: false, message: GONE };
  const person = t.people.find((p) => p.person_key === personKey);
  if (!t.email.html || !person) return { ok: false, message: "Upload the email first." };
  const { subject, html } = renderFor(person, t.committeeName, t.email);
  const { error } = await createAdminClient().rpc("mark_thank_you_previewed", { p_actor: user.id, p_committee: committeeId, p_version: t.email.version });
  if (error) return { ok: false, message: friendlyDbError(error) };
  refresh(committeeId);
  return { ok: true, data: { subject, html, version: t.email.version } };
}

/** One copy, to the signed-in super admin only, filled in as `personKey`. */
export async function sendThankYouTest(committeeId: string, personKey: string): Promise<ActionResult> {
  const { user } = await assertAccess({ superAdmin: true });
  const t = isId(committeeId) ? await loadThankYou(committeeId) : null;
  if (!t) return { ok: false, message: GONE };
  const person = t.people.find((p) => p.person_key === personKey);
  if (!t.email.html || !person) return { ok: false, message: "Upload the email first." };
  if (!user.email) return { ok: false, message: "Your account has no email address." };
  const mail = renderFor(person, t.committeeName, t.email);
  const r = await sendNowOrQueue({ ...mail, subject: `[Test] ${mail.subject}`.slice(0, 300), to: user.email, kind: "test", priority: PRIORITY.transactional, createdBy: user.id });
  return { ok: true, message: r.status === "sent" ? `Test sent to ${user.email}.` : `Test queued for ${user.email}: ${r.reason === "daily_limit" ? "today's sending limit is used up." : "sending failed, it will retry automatically."}` };
}

export async function sendThankYou(committeeId: string, personKeys: string[], version: number): Promise<ActionResult> {
  const { user } = await assertAccess({ superAdmin: true });
  const keys = z.array(z.guid()).min(1).max(500).safeParse(personKeys);
  if (!keys.success || !Number.isInteger(version)) return { ok: false, message: "Tick at least one person." };
  const t = isId(committeeId) ? await loadThankYou(committeeId) : null;
  if (!t) return { ok: false, message: GONE };
  if (!t.email.html) return { ok: false, message: "Upload the email first." };
  if (t.email.version !== version) return { ok: false, message: "The email changed since you opened this page. Reload and preview it again." };
  const wanted = new Set(keys.data);
  const items = t.people.filter((p) => wanted.has(p.person_key) && canReceive(p)).map((p) => {
    const m = renderFor(p, t.committeeName, t.email);
    return { person_key: p.person_key, email: p.email, subject: m.subject, html: m.html, body_text: m.text };
  });
  if (!items.length) return { ok: false, message: "Everyone you ticked already has a copy queued or sent." };
  // The database skips anyone already queued, so a double click can't add a second copy.
  const { data, error } = await createAdminClient().rpc("queue_thank_you", { p_actor: user.id, p_committee: committeeId, p_version: version, p_items: items });
  if (error) return { ok: false, message: friendlyDbError(error) };
  refresh(committeeId);
  return { ok: true, message: `${data} email${data === 1 ? "" : "s"} queued. Sending starts within 10 minutes.` };
}

export async function retryThankYou(committeeId: string): Promise<ActionResult> {
  const { user } = await assertAccess({ superAdmin: true });
  if (!isId(committeeId)) return { ok: false, message: GONE };
  const { data, error } = await createAdminClient().rpc("retry_thank_you", { p_actor: user.id, p_committee: committeeId });
  if (error) return { ok: false, message: friendlyDbError(error) };
  refresh(committeeId);
  return { ok: true, message: data ? `${data} failed email${data === 1 ? "" : "s"} queued again.` : "Nothing to retry." };
}
