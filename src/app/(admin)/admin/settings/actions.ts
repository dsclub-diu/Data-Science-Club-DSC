"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { friendlyDbError, type ActionResult } from "@/lib/action-result";
import { logAudit } from "@/lib/audit-server";
import { enqueueEmail, PRIORITY } from "@/lib/email-queue";
import { testEmail } from "@/lib/email-templates";
import { drainQueue } from "@/lib/mail-cron";
import { normalizeBdPhone } from "@/lib/membership";
import { createClient } from "@/lib/supabase/server";

async function superAdmin() {
  const s = await getSession();
  if (!s.user || !s.access.isSuperAdmin) throw new Error("Forbidden: super admin only");
  return s;
}

const settingsSchema = z.object({
  membership_fee: z.coerce.number().int("Whole taka only.").min(1, "Fee must be at least ৳1.").max(100000),
  bkash_number: z.string().trim().refine((v) => normalizeBdPhone(v) !== null, "Enter a Bangladeshi mobile number.").transform((v) => normalizeBdPhone(v)!),
  bkash_account_name: z.string().trim().min(1, "Enter the account name.").max(80),
});
export type SettingsInput = z.input<typeof settingsSchema>;

export async function saveSettings(input: SettingsInput): Promise<ActionResult> {
  await superAdmin();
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

export async function sendTestEmail(): Promise<ActionResult> {
  const { user, profile } = await superAdmin();
  if (!user.email) return { ok: false, message: "Your account has no email address." };
  await enqueueEmail({ ...testEmail({ name: profile?.full_name ?? null }), to: user.email, kind: "test", priority: PRIORITY.transactional, createdBy: user.id });
  await logAudit(user.id, "settings.test_email", { to: user.email });
  return { ok: true, message: `Queued for ${user.email}. It goes out on the next queue run (or press “Send queued mail now”).` };
}

export async function runQueueNow(): Promise<ActionResult> {
  const { user } = await superAdmin();
  try {
    const r = await drainQueue();
    await logAudit(user.id, "settings.run_queue", r);
    revalidatePath("/admin/settings");
    return { ok: r.failed === 0, message: `Sent ${r.sent}, failed ${r.failed}${r.digest ? `, queued ${r.digest} digest emails` : ""}.` } as ActionResult;
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Queue run failed." };
  }
}
