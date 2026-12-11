import "server-only";
import { getAnnouncements } from "@/lib/announcements";
import { getCommittee } from "@/lib/committee";
import { getEvents } from "@/lib/events";
import { createClient } from "@/lib/supabase/server";

export type HomeBlock = { id: string; title: string; body: string };
export type SiteStats = { members: number; alumni: number; events_held: number; upcoming_events: number; photos: number; committee: number };
export type StripPhoto = { id: string; image_url: string; alt: string; width: number | null; height: number | null; album_slug: string };

/** Everything the home page needs, loaded in parallel. Each part degrades to empty on error. */
export async function getHomeData() {
  const supabase = await createClient();
  const [blocks, stats, events, committee, announcements, strip] = await Promise.all([
    supabase.from("home_blocks").select("id, title, body"),
    supabase.rpc("site_stats"),
    getEvents(),
    getCommittee(),
    getAnnouncements(3, { publicOnly: true }),
    galleryStrip(),
  ]);
  if (blocks.error) console.error("[home] blocks failed:", blocks.error.message);
  if (stats.error) console.error("[home] stats failed:", stats.error.message);
  const s = (stats.data as Record<string, number | string>[] | null)?.[0];
  return {
    blocks: Object.fromEntries(((blocks.data ?? []) as HomeBlock[]).map((b) => [b.id, b])) as Record<string, HomeBlock | undefined>,
    stats: s ? (Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Number(v)])) as SiteStats) : null,
    upcoming: events.ok ? events.upcoming.filter((e) => e.status === "published").slice(0, 3) : [],
    past: events.ok ? events.past.filter((e) => e.status === "published").slice(0, 3) : [],
    committee: committee.ok ? { rows: committee.rows.slice(0, 3), termLabel: committee.termLabel, count: committee.count } : null,
    announcements,
    strip,
  };
}

/** Latest photos from published albums (explicit status filter, so managers never see drafts here). */
async function galleryStrip(limit = 12): Promise<StripPhoto[]> {
  const supabase = await createClient();
  const { data: albums, error } = await supabase.from("gallery_albums").select("id, slug")
    .eq("status", "published").order("taken_on", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false }).limit(6);
  if (error || !albums?.length) return [];
  const slug = new Map(albums.map((a) => [a.id as string, a.slug as string]));
  const { data: photos } = await supabase.from("gallery_photos").select("id, image_url, alt, width, height, album_id")
    .in("album_id", [...slug.keys()]).order("sort_order").order("created_at").limit(60);
  // Round-robin across albums so one big album doesn't fill the strip.
  const byAlbum = new Map<string, StripPhoto[]>();
  for (const p of photos ?? []) {
    const list = byAlbum.get(p.album_id) ?? [];
    list.push({ id: p.id, image_url: p.image_url, alt: p.alt, width: p.width, height: p.height, album_slug: slug.get(p.album_id)! });
    byAlbum.set(p.album_id, list);
  }
  const out: StripPhoto[] = [];
  const queues = albums.map((a) => byAlbum.get(a.id) ?? []);
  while (out.length < limit && queues.some((q) => q.length)) for (const q of queues) if (q.length && out.length < limit) out.push(q.shift()!);
  return out;
}
