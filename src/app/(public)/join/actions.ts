"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth";
import { applicationSchema, firstErrors, monthToDate, type FieldErrors } from "@/lib/membership";
import { getMyMember } from "@/lib/membership-server";
import { createClient } from "@/lib/supabase/server";

export type ApplyResult = { ok: true } | { ok: false; message: string; errors?: FieldErrors };

const GENERIC = "We couldn't save your application. Please try again.";

/**
 * Create or re-submit the caller's members row. RLS limits writes to the
 * caller's own row; the members_enforce trigger decides what may change and
 * turns a rejected row back into pending.
 */
export async function submitApplication(input: unknown): Promise<ApplyResult> {
  const { user, profile } = await getSession();
  if (!user) return { ok: false, message: "Your session has expired. Please sign in again." };

  const parsed = applicationSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Please fix the highlighted fields.", errors: firstErrors(parsed.error) };
  const v = parsed.data;

  const existing = await getMyMember(user.id);
  if (existing && existing.status !== "rejected") {
    return { ok: false, message: existing.status === "pending" ? "Your application is already in review." : "You're already a member." };
  }

  const supabase = await createClient();
  const row = {
    student_id: v.student_id,
    department: v.department,
    batch: v.batch,
    expected_graduation: monthToDate(v.expected_graduation),
    phone: v.phone || null,
    university_email: v.university_email,
    github_linkedin: v.github_linkedin || null,
    interests: v.interests,
    photo_url: existing?.photo_url ?? profile?.avatar_url ?? null,
    bkash_number: v.bkash_number,
    bkash_trxid: v.bkash_trxid,
    fee_amount: v.fee_amount,
  };
  const { error } = existing
    ? await supabase.from("members").update(row).eq("id", user.id)
    : await supabase.from("members").insert(row);
  if (error) {
    if (error.code === "23505" && /student_id/.test(error.message)) {
      return {
        ok: false,
        message: "Please fix the highlighted fields.",
        errors: { student_id: "This student ID is already registered to another account. Contact the club if that's a mistake." },
      };
    }
    if (error.code === "23505") return { ok: false, message: "You've already applied. Refresh the page to see its status." };
    console.error("[join] save failed:", error.code, error.message);
    return { ok: false, message: GENERIC };
  }

  // Keep the profile in step (own row; RLS + column grants). Best effort.
  const { error: pErr } = await supabase
    .from("profiles")
    .update({ full_name: v.full_name, student_id: v.student_id, department: v.department, batch: v.batch, phone: v.phone || null })
    .eq("id", user.id);
  if (pErr) console.error("[join] profile sync failed:", pErr.message);

  revalidatePath("/join");
  revalidatePath("/dashboard");
  return { ok: true };
}
