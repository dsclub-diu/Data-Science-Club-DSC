"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertPermission } from "@/lib/auth";
import { friendlyDbError, type ActionResult } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";

/**
 * Committee terms. RLS (committee.manage, no own terms, tier 1–2 super admin
 * only) and the holder-limit trigger are the real rules; errors come back as
 * readable toasts. Changes are audit-logged by the table trigger.
 */
export type Candidate = { id: string; full_name: string | null; email: string | null; member_code: string | null; status: string | null };

export async function searchCandidates(q: string): Promise<Candidate[]> {
  await assertPermission("committee.manage");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("committee_candidates", { p_search: q.slice(0, 80) });
  if (error) return [];
  return (data ?? []) as Candidate[];
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const termSchema = z.object({
  member_id: z.guid("Pick a person."),
  position_id: z.guid("Pick a position."),
  term_label: z.string().trim().min(2, "Enter a term label, e.g. 2026-27.").max(40),
  start_date: z.string().regex(DATE, "Pick a start date."),
  end_date: z.string().regex(DATE).nullable(),
}).refine((t) => !t.end_date || t.end_date >= t.start_date, { message: "The end date is before the start date.", path: ["end_date"] });
export type TermInput = z.input<typeof termSchema>;

const ok = (message: string): ActionResult => {
  revalidatePath("/admin/committee");
  revalidatePath("/committee");
  return { ok: true, message };
};

export async function assignTerm(input: TermInput): Promise<ActionResult> {
  await assertPermission("committee.manage");
  const t = termSchema.safeParse(input);
  if (!t.success) return { ok: false, message: t.error.issues[0]!.message };
  const supabase = await createClient();
  const { error } = await supabase.from("committee_terms").insert(t.data);
  if (error) return { ok: false, message: friendlyDbError(error) };
  return ok("Term added.");
}

export async function endTerm(id: string, endDate: string): Promise<ActionResult> {
  await assertPermission("committee.manage");
  if (!DATE.test(endDate)) return { ok: false, message: "Pick an end date." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("committee_terms").update({ end_date: endDate }).eq("id", id).select("id");
  if (error) return { ok: false, message: /start_date|check/.test(error.message) ? "The end date can't be before the start date." : friendlyDbError(error) };
  if (!data?.length) return { ok: false, message: "Not allowed: tier 1–2 and your own terms are super-admin only." };
  return ok("Term ended.");
}

export async function deleteTerm(id: string): Promise<ActionResult> {
  await assertPermission("committee.manage");
  const supabase = await createClient();
  const { data, error } = await supabase.from("committee_terms").delete().eq("id", id).select("id");
  if (error) return { ok: false, message: friendlyDbError(error) };
  if (!data?.length) return { ok: false, message: "Not allowed: tier 1–2 and your own terms are super-admin only." };
  return ok("Term removed. (The audit log keeps a record.)");
}
