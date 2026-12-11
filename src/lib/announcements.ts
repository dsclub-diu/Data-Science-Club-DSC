import "server-only";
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
  const supabase = await createClient();
  let query = supabase.from("announcement_feed").select(ANNOUNCEMENT_COLUMNS).eq("status", "published");
  if (publicOnly) query = query.eq("audience", "public");
  const { data, error } = await query.order("pinned", { ascending: false }).order("published_at", { ascending: false }).limit(limit);
  if (error) {
    console.error("[announcements] load failed:", error.message);
    return [];
  }
  return (data ?? []) as Announcement[];
}
