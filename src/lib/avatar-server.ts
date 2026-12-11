import "server-only";
import { createAdminClient } from "@/lib/supabase/server";

/**
 * Photo rules (migration 023): general members always show their Google photo;
 * only current committee members upload their own, and committee.manage can set
 * any committee member's. The database functions (set_profile_photo,
 * resolve_photo_choice, link_committee_person) enforce and audit this; this file
 * only cleans up storage afterwards.
 */
const PUBLIC_PREFIX = () => `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/avatars/`;

/** Storage path of one of our avatars uploads, or null for anything else (e.g. a Google photo). */
export function avatarPath(url: string | null | undefined): string | null {
  if (!url || !url.startsWith(PUBLIC_PREFIX())) return null;
  const path = decodeURIComponent(url.slice(PUBLIC_PREFIX().length).split("?")[0]!);
  return /^[\w-]+\/[\w.-]+$/.test(path) ? path : null;
}

/**
 * Delete a photo that is no longer used (secret key; callers have run the
 * permission-checked database function that returned it). Skips URLs outside
 * the avatars bucket and files still referenced by a profile or a name-only
 * committee person. Never throws.
 */
export async function deleteUnusedAvatar(url: string | null | undefined): Promise<boolean> {
  const path = avatarPath(url);
  if (!path) return false;
  try {
    const admin = createAdminClient();
    const [a, b, c] = await Promise.all([
      admin.from("profiles").select("id", { count: "exact", head: true }).eq("custom_avatar_url", url!),
      admin.from("profiles").select("id", { count: "exact", head: true }).eq("pending_avatar_url", url!),
      admin.from("committee_people").select("id", { count: "exact", head: true }).eq("photo_url", url!),
    ]);
    if (a.error || b.error || c.error) throw new Error((a.error ?? b.error ?? c.error)!.message);
    if ((a.count ?? 0) + (b.count ?? 0) + (c.count ?? 0) > 0) return false;
    const { error } = await admin.storage.from("avatars").remove([path]);
    if (error) throw new Error(error.message);
    return true;
  } catch (e) {
    console.error("[avatars] cleanup failed:", e instanceof Error ? e.message : e);
    return false;
  }
}
