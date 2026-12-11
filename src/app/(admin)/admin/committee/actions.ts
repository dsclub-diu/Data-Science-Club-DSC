"use server";

import { revalidatePath } from "next/cache";
import { revalidatePublic } from "@/lib/public-cache";
import { z } from "zod";
import { assertPermission } from "@/lib/auth";
import { friendlyDbError, type ActionResult } from "@/lib/action-result";
import { avatarPath, deleteUnusedAvatar } from "@/lib/avatar-server";
import { ensureCard, refreshCardsForTerms } from "@/lib/id-card-server";
import { createClient } from "@/lib/supabase/server";

/**
 * Committee terms and name-only people (migration 020). RLS (committee.manage,
 * no own terms, tier 1–2 super admin only) and the holder-limit trigger are the
 * real rules; errors come back as readable toasts. Changes are audit-logged by
 * the table triggers; linking logs `committee_people.link`.
 */
export type Candidate = {
  id: string; kind: "member" | "person"; full_name: string | null; email: string | null;
  member_code: string | null; status: string | null; department: string | null; batch: string | null;
};

export async function searchCandidates(q: string): Promise<Candidate[]> {
  await assertPermission("committee.manage");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("committee_candidates", { p_search: q.slice(0, 80) });
  if (error) return [];
  return (data ?? []) as Candidate[];
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const termSchema = z.object({
  member_id: z.guid("Pick a person.").nullable().default(null),
  committee_person_id: z.guid("Pick a person.").nullable().default(null),
  position_id: z.guid("Pick a position."),
  term_label: z.string().trim().min(2, "Enter a term label, e.g. 2026-27.").max(40),
  start_date: z.string().regex(DATE, "Pick a start date."),
  end_date: z.string().regex(DATE).nullable(),
}).refine((t) => !t.end_date || t.end_date >= t.start_date, { message: "The end date is before the start date.", path: ["end_date"] })
  .refine((t) => (t.member_id ? 1 : 0) + (t.committee_person_id ? 1 : 0) === 1, { message: "Pick a person.", path: ["member_id"] });
export type TermInput = z.input<typeof termSchema>;

const ok = (message: string): ActionResult => {
  revalidatePath("/admin/committee");
  revalidatePath("/committee");
  revalidatePublic("committee", "home");
  return { ok: true, message };
};

export async function assignTerm(input: TermInput): Promise<ActionResult> {
  const { user } = await assertPermission("committee.manage");
  const t = termSchema.safeParse(input);
  if (!t.success) return { ok: false, message: t.error.issues[0]!.message };
  const supabase = await createClient();
  const { data, error } = await supabase.from("committee_terms").insert(t.data).select("member_id");
  if (error) return { ok: false, message: friendlyDbError(error) };
  await refreshCardsForTerms((data ?? []).map((r) => r.member_id), user.id, "term.assign"); // the position on their ID card
  return ok("Term added.");
}

export async function endTerm(id: string, endDate: string): Promise<ActionResult> {
  const { user } = await assertPermission("committee.manage");
  if (!DATE.test(endDate)) return { ok: false, message: "Pick an end date." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("committee_terms").update({ end_date: endDate }).eq("id", id).select("id, member_id");
  if (error) return { ok: false, message: /start_date|check/.test(error.message) ? "The end date can't be before the start date." : friendlyDbError(error) };
  if (!data?.length) return { ok: false, message: "Not allowed: tier 1–2 and your own terms are super-admin only." };
  await refreshCardsForTerms(data.map((r) => r.member_id), user.id, "term.end");
  return ok("Term ended.");
}

export async function deleteTerm(id: string): Promise<ActionResult> {
  const { user } = await assertPermission("committee.manage");
  const supabase = await createClient();
  const { data, error } = await supabase.from("committee_terms").delete().eq("id", id).select("id, member_id");
  if (error) return { ok: false, message: friendlyDbError(error) };
  if (!data?.length) return { ok: false, message: "Not allowed: tier 1–2 and your own terms are super-admin only." };
  await refreshCardsForTerms(data.map((r) => r.member_id), user.id, "term.delete");
  return ok("Term removed. (The audit log keeps a record.)");
}

// ---------------------------------------------------------------------------
// Name-only people (no account)
// ---------------------------------------------------------------------------
const optText = (max: number) => z.string().trim().max(max).transform((v) => v || null).nullable().default(null);
const httpUrl = (label: string) => z.string().trim().max(500)
  .refine((v) => !v || /^https?:\/\/\S+$/i.test(v), `${label} must start with http:// or https://.`)
  .transform((v) => v || null).nullable().default(null);
const personSchema = z.object({
  full_name: z.string().trim().min(2, "Enter the person's name.").max(120, "That name is too long."),
  photo_url: httpUrl("The photo link"),
  department: optText(80),
  batch: optText(20),
  email: z.string().trim().toLowerCase().max(320)
    .refine((v) => !v || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), "That email doesn't look right.")
    .transform((v) => v || null).nullable().default(null),
  linkedin_url: httpUrl("The LinkedIn link"),
  facebook_url: httpUrl("The Facebook link"),
});
export type PersonInput = z.input<typeof personSchema>;
const firstIssue = (e: z.ZodError) => e.issues[0]!.message;

/** Create a name-only person and assign their first term in one transaction. */
export async function addPersonAndAssign(person: PersonInput, term: Omit<TermInput, "member_id" | "committee_person_id">): Promise<ActionResult> {
  await assertPermission("committee.manage");
  const p = personSchema.safeParse(person);
  if (!p.success) return { ok: false, message: firstIssue(p.error) };
  const t = termSchema.safeParse({ ...term, committee_person_id: "00000000-0000-4000-8000-000000000000" });
  if (!t.success) return { ok: false, message: firstIssue(t.error) };
  const supabase = await createClient();
  const { error } = await supabase.rpc("create_committee_person_with_term", {
    p_full_name: p.data.full_name, p_photo_url: p.data.photo_url ?? "", p_department: p.data.department ?? "",
    p_batch: p.data.batch ?? "", p_email: p.data.email ?? "", p_position: t.data.position_id,
    p_term_label: t.data.term_label, p_start_date: t.data.start_date, p_end_date: t.data.end_date,
  });
  if (error) return { ok: false, message: friendlyDbError(error) };
  return ok(`Added ${p.data.full_name} (no account) and assigned the term.`);
}

export async function updatePerson(id: string, person: PersonInput): Promise<ActionResult> {
  await assertPermission("committee.manage");
  if (!z.guid().safeParse(id).success) return { ok: false, message: "Unknown person." };
  const p = personSchema.safeParse(person);
  if (!p.success) return { ok: false, message: firstIssue(p.error) };
  const supabase = await createClient();
  const { data, error } = await supabase.from("committee_people").update(p.data).eq("id", id).select("id");
  if (error) return { ok: false, message: friendlyDbError(error) };
  if (!data?.length) return { ok: false, message: "That person no longer exists." };
  return ok("Saved.");
}

export async function deletePerson(id: string): Promise<ActionResult> {
  await assertPermission("committee.manage");
  if (!z.guid().safeParse(id).success) return { ok: false, message: "Unknown person." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("committee_people").delete().eq("id", id).select("id");
  if (error) return { ok: false, message: friendlyDbError(error) };
  if (!data?.length) return { ok: false, message: "That person no longer exists." };
  return ok("Person removed. (The audit log keeps a record.)");
}

/** Registered accounts to link a name-only person to. */
export async function searchAccounts(q: string): Promise<Candidate[]> {
  return (await searchCandidates(q)).filter((c) => c.kind === "member");
}

/** Move a name-only person's terms onto a real account and remove the name-only record. */
export async function linkPerson(personId: string, profileId: string): Promise<ActionResult> {
  const { user } = await assertPermission("committee.manage");
  if (!z.guid().safeParse(personId).success || !z.guid().safeParse(profileId).success) return { ok: false, message: "Pick an account." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("link_committee_person", { p_person: personId, p_profile: profileId });
  if (error) return { ok: false, message: friendlyDbError(error) };
  const r = (data ?? {}) as { terms_moved?: number; photo?: "applied" | "pending" | "none"; replaced_pending_photo?: string | null };
  await deleteUnusedAvatar(r.replaced_pending_photo);
  // Their terms (and maybe photo) are now on the account: redraw their ID card if they have one.
  await refreshCardsForTerms([profileId], user.id, "term.link");
  const n = Number(r.terms_moved ?? 0);
  const photo = r.photo === "applied" ? " Their club photo is now their profile photo."
    : r.photo === "pending" ? " They already have a photo, so they'll be asked which one to keep the next time they sign in." : "";
  return ok(`Linked. ${n} term${n === 1 ? "" : "s"} moved to the account.${photo}`);
}

/**
 * Change (or with null, reset to their Google photo) a committee member's photo.
 * committee.manage; the upload goes to avatars/committee/. set_profile_photo
 * re-checks that they hold a committee term and audit-logs it.
 */
export async function setCommitteeMemberPhoto(profileId: string, url: string | null): Promise<ActionResult> {
  await assertPermission("committee.manage");
  if (!z.guid().safeParse(profileId).success) return { ok: false, message: "Unknown person." };
  if (url !== null && !avatarPath(url)?.startsWith("committee/")) return { ok: false, message: "Upload the photo here first." };
  const supabase = await createClient();
  const { data: replaced, error } = await supabase.rpc("set_profile_photo", { p_profile: profileId, p_url: url });
  if (error) return { ok: false, message: friendlyDbError(error) };
  await deleteUnusedAvatar(replaced as string | null);
  await ensureCard(profileId).catch(() => false); // ID card shows the new photo
  revalidatePath("/dashboard", "layout");
  revalidatePath("/admin", "layout");
  revalidatePublic("committee", "home");
  return ok(url ? "Photo updated." : "Photo reset to their Google photo.");
}
