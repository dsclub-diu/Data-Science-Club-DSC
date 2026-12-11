import "server-only";
import { enqueueEmail, PRIORITY } from "@/lib/email-queue";
import { rejectionEmail } from "@/lib/email-templates";
import { issueWelcome } from "@/lib/id-card-server";
import { createAdminClient } from "@/lib/supabase/server";

/** Name + login email of a member (secret key; callers have checked permissions). */
export async function contactOf(memberId: string): Promise<{ email: string | null; name: string | null }> {
  const { data, error } = await createAdminClient().from("profiles").select("email, full_name").eq("id", memberId).maybeSingle();
  if (error) throw new Error(`[member-events] profile lookup failed: ${error.message}`);
  return { email: (data?.email as string | null) ?? null, name: (data?.full_name as string | null) ?? null };
}

/** After approve_member(): generate the ID card and queue the welcome email (card attached). */
export async function onMemberApproved(memberId: string): Promise<boolean> {
  return issueWelcome(memberId);
}

/** After reject_member(): email the reason. */
export async function onMemberRejected(memberId: string, reason: string): Promise<void> {
  const { email, name } = await contactOf(memberId);
  if (!email) return;
  await enqueueEmail({ ...rejectionEmail({ name, reason }), to: email, kind: "rejection", priority: PRIORITY.transactional });
}
