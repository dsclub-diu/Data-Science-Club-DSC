"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { friendlyDbError, type ActionResult } from "@/lib/action-result";
import { logAudit } from "@/lib/audit-server";
import { testEmail } from "@/lib/email-templates";
import { drainQueue } from "@/lib/mail-cron";
import { describeSmtpError, mailAuthLabel, missingMailEnv } from "@/lib/mail-health";
import { sendMail, verifySmtp } from "@/lib/mailer";
import { normalizeBdPhone } from "@/lib/membership";
import { createClient } from "@/lib/supabase/server";

/** Super admin or settings.manage (migration 026). RLS on site_settings re-checks has_permission('settings.manage'). */
async function settingsAccess() {
  const s = await getSession();
  return s.user && can(s.access, "settings.manage") ? (s as typeof s & { user: NonNullable<typeof s.user> }) : null;
}
const FORBIDDEN: ActionResult = { ok: false, message: "Not allowed: you need the settings.manage permission." };

const settingsSchema = z.object({
  membership_fee: z.coerce.number().int("Whole taka only.").min(1, "Fee must be at least ৳1.").max(100000),
  bkash_number: z.string().trim().refine((v) => normalizeBdPhone(v) !== null, "Enter a Bangladeshi mobile number.").transform((v) => normalizeBdPhone(v)!),
  bkash_account_name: z.string().trim().min(1, "Enter the account name.").max(80),
});
export type SettingsInput = z.input<typeof settingsSchema>;

export async function saveSettings(input: SettingsInput): Promise<ActionResult> {
  if (!(await settingsAccess())) return FORBIDDEN;
  const p = settingsSchema.safeParse(input);
  if (!p.success) return { ok: false, message: p.error.issues[0]!.message };
  const supabase = await createClient();
  const { data, error } = await supabase.from("site_settings").update(p.data).eq("id", true).select("id");
  if (error) return { ok: false, message: friendlyDbError(error) };
  if (!data?.length) return { ok: false, message: "Not allowed." };
  revalidatePath("/admin/settings");
  revalidatePath("/join");
  return { ok: true, message: "Settings saved. The join page shows them now." };
}

const sessionSchema = z.object({
  idle_timeout_minutes: z.coerce.number().int("Whole minutes only.").min(5, "At least 5 minutes.").max(240, "At most 240 minutes (4 hours)."),
});

/** Idle sign-out minutes (site_settings.idle_timeout_minutes, migration 018). /admin pages stay capped at 15. */
export async function saveSessionSettings(input: z.input<typeof sessionSchema>): Promise<ActionResult> {
  if (!(await settingsAccess())) return FORBIDDEN;
  const p = sessionSchema.safeParse(input);
  if (!p.success) return { ok: false, message: p.error.issues[0]!.message };
  const supabase = await createClient();
  const { data, error } = await supabase.from("site_settings").update(p.data).eq("id", true).select("id");
  if (error) return { ok: false, message: friendlyDbError(error) };
  if (!data?.length) return { ok: false, message: "Not allowed." };
  revalidatePath("/dashboard", "layout");
  revalidatePath("/admin", "layout"); // the idle limit reaches clients via /api/session and these layouts
  return { ok: true, message: `Idle sign-out set to ${p.data.idle_timeout_minutes} minutes.` };
}

/**
 * Send a test message to yourself right now (not through the queue), so the
 * exact SMTP reply comes back on this page.
 */
export async function sendTestEmail(): Promise<ActionResult> {
  const s = await settingsAccess();
  if (!s) return FORBIDDEN;
  const { user, profile } = s;
  if (!user.email) return { ok: false, message: "Your account has no email address." };
  const missing = missingMailEnv();
  if (missing.length) return { ok: false, message: `Not sent: ${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} empty in the server environment.` };
  try {
    const mail = testEmail({ name: profile?.full_name ?? null });
    const info = await sendMail({ to: user.email, subject: mail.subject, html: mail.html, text: mail.text });
    await logAudit(user.id, "settings.test_email", { to: user.email, ok: true }).catch(() => {});
    return { ok: true, message: `Sent to ${user.email}. SMTP replied: ${info.response ?? "OK"}` };
  } catch (e) {
    const error = `(${mailAuthLabel()}) ${describeSmtpError(e)}`;
    console.error("[settings] test email failed:", error);
    await logAudit(user.id, "settings.test_email", { to: user.email, ok: false, error }).catch(() => {});
    return { ok: false, message: `SMTP error: ${error}` };
  }
}

/** Log in to the SMTP server without sending anything. */
export async function checkSmtp(): Promise<ActionResult> {
  if (!(await settingsAccess())) return FORBIDDEN;
  const missing = missingMailEnv();
  if (missing.length) return { ok: false, message: `${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} empty in the server environment.` };
  try {
    await verifySmtp();
    return { ok: true, message: `Connected to ${process.env.SMTP_HOST || "smtp.gmail.com"}:${process.env.SMTP_PORT || 465} and logged in as ${process.env.SMTP_USER} (${mailAuthLabel()}).` };
  } catch (e) {
    return { ok: false, message: `SMTP error (${mailAuthLabel()}): ${describeSmtpError(e)}` };
  }
}

export async function runQueueNow(): Promise<ActionResult> {
  const s = await settingsAccess();
  if (!s) return FORBIDDEN;
  const { user } = s;
  try {
    const r = await drainQueue();
    await logAudit(user.id, "settings.run_queue", r);
    revalidatePath("/admin/settings");
    return { ok: r.failed === 0, message: `Sent ${r.sent}, failed ${r.failed}${r.digest ? `, queued ${r.digest} digest emails` : ""}.` } as ActionResult;
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Queue run failed." };
  }
}
