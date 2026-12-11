import "server-only";
import { createPublicClient, publicCached } from "@/lib/public-cache";
import { createClient } from "@/lib/supabase/server";

export type Announcement = {
  id: string; title: string; body: string; audience: "public" | "members"; pinned: boolean; status: "published" | "hidden";
  published_at: string; emailed_at: string | null; created_by: string | null; updated_at: string; author_name: string | null;
};
export const ANNOUNCEMENT_COLUMNS = "id, title, body, audience, pinned, status, published_at, emailed_at, created_by, updated_at, author_name";

/**
 * Published announcements, pinned first, then newest. Public pages pass
 * `publicOnly` so every visitor sees the same site; the member area leaves it
 * off and RLS decides whether members-only posts are included.
 */
export async function getAnnouncements(limit = 50, { publicOnly = false } = {}): Promise<Announcement[]> {
  if (publicOnly) {
    try {
      return await loadPublicAnnouncements(limit);
    } catch (e) {
      console.error(e instanceof Error ? e.message : e);
      return [];
    }
  }
  const supabase = await createClient();
  const { data, error } = await supabase.from("announcement_feed").select(ANNOUNCEMENT_COLUMNS).eq("status", "published")
    .order("pinned", { ascending: false }).order("published_at", { ascending: false }).limit(limit);
  if (error) {
    console.error("[announcements] load failed:", error.message);
    return [];
  }
  return (data ?? []) as Announcement[];
}

/** Public posts only: identical for everyone, so cached (see public-cache.ts). */
const loadPublicAnnouncements = publicCached(async (limit: number) => {
  const { data, error } = await createPublicClient().from("announcement_feed").select(ANNOUNCEMENT_COLUMNS)
    .eq("status", "published").eq("audience", "public")
    .order("pinned", { ascending: false }).order("published_at", { ascending: false }).limit(limit);
  if (error) throw new Error(`[announcements] load failed: ${error.message}`);
  return (data ?? []) as Announcement[];
}, "public-announcements", ["announcements", "home"]);
