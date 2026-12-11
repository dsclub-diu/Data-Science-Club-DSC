"use server";

import { revalidatePath } from "next/cache";
import { assertPermission } from "@/lib/auth";
import { friendlyDbError, type ActionResult } from "@/lib/action-result";
import { devSendNote, sendQueuedNowInDev } from "@/lib/mail-cron";
import { onMemberApproved, onMemberRejected } from "@/lib/member-events";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f-]{36}$/i;

/** Each action calls a security definer function that re-checks the permission and logs to audit_log. */
export async function verifyPaymentAction(memberId: string): Promise<ActionResult> {
  await assertPermission("members.approve");
  if (!UUID.test(memberId)) return { ok: false, message: "Unknown application." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("verify_payment", { p_member: memberId });
  if (error) return { ok: false, message: friendlyDbError(error) };
  revalidatePath("/dashboard/approvals");
  return { ok: true, message: "Payment marked as verified." };
}

export async function approveAction(memberId: string): Promise<ActionResult> {
  await assertPermission("members.approve");
  if (!UUID.test(memberId)) return { ok: false, message: "Unknown application." };
  const supabase = await createClient();
  const { data: code, error } = await supabase.rpc("approve_member", { p_member: memberId });
  if (error) return { ok: false, message: friendlyDbError(error) };
  // Card + welcome email. Approval already succeeded; failures here are logged and retryable from /admin/members.
  const followUp = await onMemberApproved(memberId).catch((e: unknown) => {
    console.error("[approvals] card/email failed:", e instanceof Error ? e.message : e);
    return false;
  });
  const dev = followUp ? await sendQueuedNowInDev() : null; // dev only: don't wait for the cron job
  revalidatePath("/dashboard/approvals");
  return {
    ok: true,
    message: followUp
      ? `Approved as ${code}. Welcome email ${devSendNote(dev)}.`
      : `Approved as ${code}. The ID card or welcome email couldn't be prepared; see the server log, then regenerate the card from Admin → Members.`,
  };
}

export async function rejectAction(memberId: string, reason: string): Promise<ActionResult> {
  await assertPermission("members.approve");
  const r = reason.trim();
  if (!UUID.test(memberId)) return { ok: false, message: "Unknown application." };
  if (r.length < 3) return { ok: false, message: "Please give a reason (at least 3 characters)." };
  if (r.length > 500) return { ok: false, message: "Keep the reason under 500 characters." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("reject_member", { p_member: memberId, p_reason: r });
  if (error) return { ok: false, message: friendlyDbError(error) };
  await onMemberRejected(memberId, r).catch((e: unknown) => console.error("[approvals] rejection email failed:", e instanceof Error ? e.message : e));
  await sendQueuedNowInDev();
  revalidatePath("/dashboard/approvals");
  return { ok: true, message: "Application rejected. The applicant will be emailed the reason." };
}
