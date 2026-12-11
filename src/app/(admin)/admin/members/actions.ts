"use server";

import { revalidatePath } from "next/cache";
import { assertPermission } from "@/lib/auth";
import { friendlyDbError, type ActionResult } from "@/lib/action-result";
import { emailCard, ensureCard } from "@/lib/id-card-server";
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
  const msg = newCode ? `New QR code issued and emailed for ${plural(done, "member")}.` : `Regenerated ${plural(done, "card")}.`;
  return done || !skipped ? { ok: true, message: skipped ? `${msg} ${skipped} skipped (not active/alumni).` : msg } : { ok: false, message: "No cards regenerated: only active and alumni members have cards." };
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
    p_batch: p.data.batch, p_graduation_date: monthToDate(p.data.expected_graduation),
  });
  if (error) return { ok: false, message: error.code === "23505" ? "That student ID belongs to another member." : friendlyDbError(error) };
  if (data === "active" || data === "alumni") {
    // The card shows department and batch; re-render now rather than on next view.
    try { await ensureCard(id); } catch (e) { console.error("[admin/members] card refresh failed:", e instanceof Error ? e.message : e); }
  }
  revalidatePath("/admin/members");
  return { ok: true, message: `Details saved (status: ${data}).` };
}
