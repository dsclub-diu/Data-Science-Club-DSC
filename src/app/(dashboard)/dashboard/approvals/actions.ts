"use server";

import { revalidatePath } from "next/cache";
import { revalidatePublic } from "@/lib/public-cache";
import { assertPermission } from "@/lib/auth";
import { friendlyDbError, type ActionResult } from "@/lib/action-result";
import { logAudit } from "@/lib/audit-server";
import { logWelcome, welcomeNote } from "@/lib/welcome-result";
import { sendQueuedNowInDev } from "@/lib/mail-cron";
import { onMemberApproved, onMemberRejected } from "@/lib/member-events";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f-]{36}$/i;

/** Each action calls a security definer function that re-checks the permission and logs to audit_log. */

/**
 * One-click approval: the reviewer confirmed `trxid` against the club's bKash
 * statement. verify_and_approve_member() marks the payment verified and approves
 * in one transaction (both audited), refusing if the TrxID changed meanwhile.
 * Then the ID card is drawn and the welcome email queued.
 */
export async function approveAction(memberId: string, trxid: string): Promise<ActionResult> {
  const { user } = await assertPermission("members.approve");
  if (!UUID.test(memberId)) return { ok: false, message: "Unknown application." };
  const supabase = await createClient();
  const { data: code, error } = await supabase.rpc("verify_and_approve_member", { p_member: memberId, p_trxid: trxid });
  if (error) return { ok: false, message: friendlyDbError(error) };
  revalidatePath("/dashboard/approvals");
  revalidatePublic("home", "verify");
  // ID card + welcome email, sent now with the server's secret key (the approver needs no mail
  // permission). Approval already succeeded; failures are logged and retried or resendable.
  try {
    const w = await onMemberApproved(memberId);
    await logWelcome(user.id, memberId, w.email, { member_code: code, card_attached: w.hasCard, via: "approve" });
    return { ok: true, message: `${welcomeNote("Approved.", w.email)} Member code ${code}${w.hasCard ? "" : "; the ID card couldn't be drawn, so it wasn't attached"}.` };
  } catch (e) {
    console.error("[approvals] card/email failed:", e instanceof Error ? e.message : e);
    await logAudit(user.id, "email.welcome", { result: "error", member_code: code, via: "approve", error: e instanceof Error ? e.message.slice(0, 300) : "unknown" }, { table: "members", id: memberId });
    return { ok: true, message: `Approved (${code}), but the welcome email couldn't be prepared. Use Admin → Members → Resend welcome email.` };
  }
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
  revalidatePublic("home", "verify");
  return { ok: true, message: "Application rejected. The applicant will be emailed the reason." };
}

/**
 * The approvals page was opened: clear the badge for everyone (shared approvals_seen_at).
 * Called from the browser after the page shows, not during render, so a hover prefetch doesn't clear it.
 */
export async function markApprovalsSeen(): Promise<ActionResult> {
  await assertPermission("members.approve");
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_approvals_seen");
  if (error) return { ok: false, message: friendlyDbError(error) };
  return { ok: true, message: "Seen." };
}
