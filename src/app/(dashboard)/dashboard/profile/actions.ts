"use server";

import { revalidatePath } from "next/cache";
import { revalidatePublic } from "@/lib/public-cache";
import { getSession } from "@/lib/auth";
import { friendlyDbError, type ActionResult } from "@/lib/action-result";
import { ensureCard } from "@/lib/id-card-server";
import { getMyMember } from "@/lib/membership-server";
import { avatarPath, deleteUnusedAvatar } from "@/lib/avatar-server";
import { profileSchema } from "@/lib/profile";
import { createClient } from "@/lib/supabase/server";

/** Card regeneration is best effort: the next view of /dashboard/id-card retries. */
const refreshCard = (id: string) => ensureCard(id).catch((e: unknown) => console.error("[profile] card refresh failed:", e instanceof Error ? e.message : e));

export async function updateProfile(input: unknown): Promise<ActionResult> {
  const { user } = await getSession();
  if (!user) return { ok: false, message: "Please sign in again." };
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Please check the form." };
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.from("profiles").update({
    full_name: v.full_name, phone: v.phone || null, email_opt_out: v.email_opt_out,
    show_department: v.show_department, show_batch: v.show_batch, show_email: v.show_email,
    show_linkedin: v.show_linkedin, show_phone: v.show_phone,
  }).eq("id", user.id);
  if (error) return { ok: false, message: friendlyDbError(error) };

  const member = await getMyMember(user.id);
  if (member) {
    const { error: mErr } = await supabase.from("members")
      .update({ phone: v.phone || null, github_linkedin: v.github_linkedin || null, interests: v.interests })
      .eq("id", user.id);
    if (mErr) return { ok: false, message: friendlyDbError(mErr) };
    await refreshCard(user.id);
  }
  revalidatePath("/dashboard/profile");
  revalidatePath("/committee");
  revalidatePublic("committee", "home");
  return { ok: true, message: "Profile saved." };
}

/**
 * Set or remove (null = back to the Google photo) your uploaded photo. Only
 * current committee members may (set_profile_photo re-checks, audits, and the
 * avatars bucket only accepts their uploads); everyone else uses their Google photo.
 */
export async function setAvatar(url: string | null): Promise<ActionResult> {
  const { user, access } = await getSession();
  if (!user) return { ok: false, message: "Please sign in again." };
  if (!access.onCommittee) return { ok: false, message: "Only current committee members can change their photo. Your Google account photo is used." };
  if (url !== null && (!avatarPath(url)?.startsWith(`${user.id}/`) || url.length > 500 || /[\s"'<>]/.test(url))) {
    return { ok: false, message: "That upload doesn't belong to you." };
  }
  const supabase = await createClient();
  const { data: replaced, error } = await supabase.rpc("set_profile_photo", { p_profile: user.id, p_url: url });
  if (error) return { ok: false, message: friendlyDbError(error) };
  await deleteUnusedAvatar(replaced as string | null);
  // Remove other leftovers in your folder (best effort; RLS limits this to it).
  const keep = url ? avatarPath(url) : null;
  const { data: files } = await supabase.storage.from("avatars").list(user.id);
  const stale = (files ?? []).map((f) => `${user.id}/${f.name}`).filter((p) => p !== keep);
  if (stale.length) await supabase.storage.from("avatars").remove(stale);
  await refreshCard(user.id);
  revalidatePath("/dashboard", "layout");
  revalidatePath("/admin", "layout");
  revalidatePublic("committee", "home");
  return { ok: true, message: url ? "Photo updated." : "Photo removed. Your Google photo is used again." };
}

/** Answer the one-time "Which photo do you want to use?" prompt (after an admin linked your committee record). */
export async function choosePhoto(useClubPhoto: boolean): Promise<ActionResult> {
  const { user } = await getSession();
  if (!user) return { ok: false, message: "Please sign in again." };
  const supabase = await createClient();
  const { data: unused, error } = await supabase.rpc("resolve_photo_choice", { p_use_club: useClubPhoto });
  if (error) return { ok: false, message: friendlyDbError(error) };
  await deleteUnusedAvatar(unused as string | null);
  await refreshCard(user.id);
  revalidatePath("/dashboard", "layout");
  revalidatePath("/admin", "layout");
  revalidatePublic("committee", "home");
  return { ok: true, message: useClubPhoto ? "Now using the club's photo." : "Kept your photo." };
}
