"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { friendlyDbError, type ActionResult } from "@/lib/action-result";
import { assertAccess } from "@/lib/auth";
import type { CommitteeMember } from "@/lib/committee";
import { refreshCardsForTerms } from "@/lib/id-card-server";
import { copyCommitteePhotos, removeCommitteePhotos } from "@/lib/past-committee-photos";
import { revalidatePublic } from "@/lib/public-cache";
import { createClient } from "@/lib/supabase/server";

/**
 * Dismiss / restore the whole committee (migration 032). Super admins only:
 * checked here and again inside the database functions, which do the change in
 * one transaction. Nothing here sends or queues email.
 */
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a start date and an end date.");
const dismissSchema = z.object({
  name: z.string().trim().min(2, "Enter a committee name, e.g. Committee 2026.").max(40, "Keep the name under 40 characters.").regex(/^[^/\\%?#]*$/, "The name can't contain / \\ % ? or #."),
  start_date: DATE,
  end_date: DATE,
  term_ids: z.array(z.guid()).min(1, "Tick at least one person.").max(500),
  keep_ids: z.array(z.guid()).max(500),
  confirm: z.literal("DISMISS", "Type DISMISS to confirm."),
  skip_failed_photos: z.boolean().default(false),
}).refine((v) => v.end_date >= v.start_date, { message: "The end date is before the start date." });
export type DismissInput = z.input<typeof dismissSchema>;
export type DismissResult = { ok: true; id: string; message: string } | { ok: false; message: string; photosFailed?: string[] };

function refreshPages() {
  revalidatePath("/dashboard", "layout");
  revalidatePath("/admin", "layout"); // menus and pages change for everyone whose position ended
  revalidatePublic("committee", "home", "verify");
}

/** Redraw cards a few at a time. A card that fails is redrawn when it is next opened. */
async function redrawCards(ids: (string | null)[], actorId: string, reason: string): Promise<number> {
  const list = [...new Set(ids.filter((x): x is string => !!x))];
  const done = await Promise.all([0, 1, 2, 3].map((w) => refreshCardsForTerms(list.filter((_, i) => i % 4 === w), actorId, reason)));
  return done.flat().length;
}

export async function dismissCommittee(input: DismissInput): Promise<DismissResult> {
  const { user } = await assertAccess({ superAdmin: true });
  const p = dismissSchema.safeParse(input);
  if (!p.success) return { ok: false, message: p.error.issues[0]!.message };
  const v = p.data;
  const supabase = await createClient();

  const { data: rows, error: loadError } = await supabase.rpc("current_committee");
  if (loadError) return { ok: false, message: friendlyDbError(loadError) };
  const picked = new Set(v.term_ids);
  const copies = await copyCommitteePhotos(((rows ?? []) as CommitteeMember[]).filter((r) => picked.has(r.term_id)));
  if (copies.failed.length && !v.skip_failed_photos) {
    await removeCommitteePhotos(copies.paths);
    return { ok: false, photosFailed: copies.failed, message: `Nothing was changed: ${copies.failed.length} photo(s) couldn't be copied.` };
  }

  const { data: id, error } = await supabase.rpc("dismiss_committee", {
    p_name: v.name, p_start_date: v.start_date, p_end_date: v.end_date, p_term_ids: v.term_ids, p_keep_ids: v.keep_ids, p_photos: copies.photos,
  });
  if (error || !id) {
    // Only a real database error means it was rolled back. After a lost connection it may have been saved, so keep the copies.
    if (error?.code) await removeCommitteePhotos(copies.paths);
    return { ok: false, message: error?.code ? friendlyDbError(error) : "The connection dropped. Reload the page to see whether the committee was dismissed before trying again." };
  }

  const { data: members } = await supabase.from("past_committee_members").select("member_id").eq("committee_id", id);
  const cards = await redrawCards((members ?? []).map((m) => m.member_id as string | null), user.id, "committee.dismiss");
  refreshPages();
  return { ok: true, id: id as string, message: `${v.name} is now a past committee. ${cards} ID card${cards === 1 ? "" : "s"} redrawn. No email was sent.` };
}

export async function restoreCommittee(id: string): Promise<ActionResult> {
  const { user } = await assertAccess({ superAdmin: true });
  if (!z.guid().safeParse(id).success) return { ok: false, message: "Unknown committee." };
  const supabase = await createClient();
  const { data: rows, error: loadError } = await supabase.from("past_committee_members").select("member_id, photo_url").eq("committee_id", id);
  if (loadError) return { ok: false, message: friendlyDbError(loadError) };
  const { data, error } = await supabase.rpc("restore_committee", { p_id: id });
  if (error) return { ok: false, message: friendlyDbError(error) };
  const r = data as { people: number; emails_cancelled: number };
  await removeCommitteePhotos((rows ?? []).map((m) => m.photo_url as string | null).filter((u): u is string => !!u));
  await redrawCards((rows ?? []).map((m) => m.member_id as string | null), user.id, "committee.restore");
  refreshPages();
  return { ok: true, message: `Committee restored: ${r.people} position${r.people === 1 ? "" : "s"} back.${r.emails_cancelled ? ` ${r.emails_cancelled} waiting thank-you email(s) cancelled.` : ""}` };
}
