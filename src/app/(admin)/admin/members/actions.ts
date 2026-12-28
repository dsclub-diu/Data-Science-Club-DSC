"use server";

import { revalidatePath } from "next/cache";
import { revalidatePublic } from "@/lib/public-cache";
import { assertAccess, assertPermission } from "@/lib/auth";
import { friendlyDbError, type ActionResult } from "@/lib/action-result";
import { logAudit } from "@/lib/audit-server";
import { emailCard, emailUpdatedCard, ensureCard, regenerateAllCards, resendWelcome, RESEND_WELCOME_MINUTES } from "@/lib/id-card-server";
import { logWelcome, welcomeNote } from "@/lib/welcome-result";
import { memberDetailsSchema, monthToDate, type MemberDetailsInput } from "@/lib/membership";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f-]{36}$/i;
const ids = (list: string[]) => [...new Set(list)].filter((i) => UUID.test(i)).slice(0, 500);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export async function suspendMembers(list: string[], reason: string): Promise<ActionResult> {
  await assertPermission("members.edit");
  const r = reason.trim();
  if (r.length < 3 || r.length > 500) return { ok: false, message: "Give a reason (3–500 characters)." };
  const supabase = await createClient();
  const failed: string[] = [];
  let done = 0;
  for (const id of ids(list)) {
    const { error } = await supabase.rpc("suspend_member", { p_member: id, p_reason: r });
    if (error) failed.push(friendlyDbError(error)); else done++;
  }
  revalidatePath("/admin/members");
  revalidatePublic("home", "committee");
  if (!failed.length) return { ok: true, message: `Suspended ${plural(done, "member")}.` };
  return { ok: done > 0, message: `Suspended ${done}; ${failed.length} skipped (${[...new Set(failed)].join("; ")}).` } as ActionResult;
}

export async function unsuspendMember(id: string): Promise<ActionResult> {
  await assertPermission("members.edit");
  if (!UUID.test(id)) return { ok: false, message: "Unknown member." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("unsuspend_member", { p_member: id });
  if (error) return { ok: false, message: friendlyDbError(error) };
  revalidatePath("/admin/members");
  revalidatePublic("home", "committee");
  return { ok: true, message: `Membership restored (${data}).` };
}

/**
 * Re-render ID cards. With `newCode`, also rotate the QR verify code (old
 * printed cards stop verifying) and email the new card.
 */
export async function regenerateCards(list: string[], newCode: boolean): Promise<ActionResult> {
  await assertPermission("members.edit");
  const supabase = await createClient();
  let done = 0, skipped = 0;
  for (const id of ids(list)) {
    try {
      if (newCode) {
        const { error } = await supabase.rpc("regenerate_verify_code", { p_member: id });
        if (error) { skipped++; continue; }
        if (await emailCard(id, "Your card has a new QR code.")) done++; else skipped++;
      } else if (await ensureCard(id, { force: true })) done++;
      else skipped++;
    } catch (e) {
      console.error("[admin/members] card failed:", e instanceof Error ? e.message : e);
      skipped++;
    }
  }
  revalidatePath("/admin/members");
  revalidatePublic("home", "committee");
  const msg = newCode ? `New QR code issued and emailed for ${plural(done, "member")}.` : `Regenerated ${plural(done, "card")}.`;
  return done || !skipped ? { ok: true, message: skipped ? `${msg} ${skipped} skipped (not active/alumni).` : msg } : { ok: false, message: "No cards regenerated: only active and alumni members have cards." };
}

/**
 * Send the welcome email again now (current ID card attached, same QR code; queued for retry if Gmail fails).
 * members.edit or super admin; once per 10 minutes per member; audited.
 */
export async function resendWelcomeEmail(memberId: string): Promise<ActionResult> {
  const { user } = await assertPermission("members.edit"); // super admins pass every permission
  if (!UUID.test(memberId)) return { ok: false, message: "Unknown member." };
  try {
    const r = await resendWelcome(memberId);
    if (!r.ok) {
      if (r.reason === "too_soon") return { ok: false, message: `A welcome email was sent to this member less than ${RESEND_WELCOME_MINUTES} minutes ago. Try again in ${r.retryInMinutes} min.` };
      if (r.reason === "no_email") return { ok: false, message: "This member's account has no email address." };
      return { ok: false, message: "Only active members can be sent the welcome email." };
    }
    await logAudit(user.id, "members.resend_welcome", { to: r.to, member_code: r.memberCode, card_attached: r.hasCard }, { table: "members", id: memberId });
    await logWelcome(user.id, memberId, r.email, { member_code: r.memberCode, card_attached: r.hasCard, via: "resend" });
    return {
      ok: true,
      message: `${welcomeNote(`Welcome email for ${r.memberCode}:`, r.email)}${r.hasCard ? "" : " (No card attached: it couldn't be drawn.)"}`,
    };
  } catch (e) {
    console.error("[admin/members] resend welcome failed:", e instanceof Error ? e.message : e);
    return { ok: false, message: "Couldn't prepare the welcome email. Admin → Settings → Email delivery shows why." };
  }
}

/** Email the member their current ID card (e.g. after a position change). Not the welcome email. */
export async function emailUpdatedIdCard(memberId: string): Promise<ActionResult> {
  const { user } = await assertPermission("members.edit");
  if (!UUID.test(memberId)) return { ok: false, message: "Unknown member." };
  try {
    const r = await emailUpdatedCard(memberId);
    if (!r.ok) {
      if (r.reason === "too_soon") return { ok: false, message: "This member's card was emailed less than 10 minutes ago. Try again later." };
      if (r.reason === "no_email") return { ok: false, message: "This member's account has no email address." };
      return { ok: false, message: "Only active and alumni members have an ID card." };
    }
    await logAudit(user.id, "members.email_card", { to: r.to, member_code: r.memberCode, result: r.email.status, queue_id: r.email.id }, { table: "members", id: memberId });
    return { ok: true, message: welcomeNote(`ID card for ${r.memberCode}:`, r.email) };
  } catch (e) {
    console.error("[admin/members] email card failed:", e instanceof Error ? e.message : e);
    return { ok: false, message: "Couldn't email the card. Admin → Settings → Email delivery shows why." };
  }
}

/** Correct student ID, department, batch or graduation month (admin_update_member, migration 014). */
export async function editMemberDetails(id: string, input: MemberDetailsInput): Promise<ActionResult> {
  await assertPermission("members.edit");
  if (!UUID.test(id)) return { ok: false, message: "Unknown member." };
  const p = memberDetailsSchema.safeParse(input);
  if (!p.success) return { ok: false, message: p.error.issues[0]!.message };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_update_member", {
    p_member_id: id, p_student_id: p.data.student_id, p_department: p.data.department,
    p_batch: p.data.batch, p_graduation_date: p.data.expected_graduation ? monthToDate(p.data.expected_graduation) : null,
  });
  if (error) return { ok: false, message: error.code === "23505" ? "That student ID belongs to another member." : friendlyDbError(error) };
  if (data === "active" || data === "alumni") {
    // The card shows department and batch; re-render now rather than on next view.
    try { await ensureCard(id); } catch (e) { console.error("[admin/members] card refresh failed:", e instanceof Error ? e.message : e); }
  }
  revalidatePath("/admin/members");
  revalidatePublic("home", "committee");
  return { ok: true, message: `Details saved (status: ${data}).` };
}

/**
 * Super admin only: redraw every member's ID card (current data, QR from siteUrl()),
 * replacing the stored PNG. Same verify codes. Emails members only if `email`.
 */
export async function regenerateAllIdCards(email: boolean): Promise<ActionResult> {
  const { user } = await assertAccess({ superAdmin: true });
  let r;
  try {
    r = await regenerateAllCards(user.id, { email: email === true });
  } catch (e) {
    console.error("[admin/members] regenerate all failed:", e instanceof Error ? e.message : e);
    return { ok: false, message: "Couldn't list the members. Nothing was changed." };
  }
  revalidatePath("/admin/members");
  if (!r.total) return { ok: true, message: "No active or alumni members have a card yet." };
  const parts = [`Regenerated ${plural(r.regenerated, "card")} of ${r.total}.`];
  if (r.failed) parts.push(`${r.failed} failed (see server logs; run it again to retry).`);
  if (email) parts.push(`${plural(r.emailed, "email")} queued${r.noEmail ? `, ${r.noEmail} without an email address` : ""}.`);
  return { ok: r.failed === 0 || r.regenerated > 0, message: parts.join(" ") } as ActionResult;
}
