import "server-only";
import { createClient } from "@/lib/supabase/server";

export type Announcement = {
  id: string; title: string; body: string; audience: "public" | "members"; pinned: boolean; status: "published" | "hidden";
  published_at: string; emailed_at: string | null; created_by: string | null; updated_at: string; author_name: string | null;
};
export const ANNOUNCEMENT_COLUMNS = "id, title, body, audience, pinned, status, published_at, emailed_at, created_by, updated_at, author_name";

/**
 * Published announcements the current visitor may see (RLS decides whether
 * members-only posts are included). Pinned first, then newest.
 */
export async function getAnnouncements(limit = 50): Promise<Announcement[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("announcement_feed").select(ANNOUNCEMENT_COLUMNS)
    .eq("status", "published").order("pinned", { ascending: false }).order("published_at", { ascending: false }).limit(limit);
  if (error) {
    console.error("[announcements] load failed:", error.message);
    return [];
  }
  return (data ?? []) as Announcement[];
}
