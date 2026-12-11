import "server-only";
import { getAnnouncements } from "@/lib/announcements";
import { getCommittee } from "@/lib/committee";
import { getEvents } from "@/lib/events";
import { createPublicClient, publicCached } from "@/lib/public-cache";

export type HomeBlock = { id: string; title: string; body: string };
export type SiteStats = { members: number; alumni: number; events_held: number; upcoming_events: number; photos: number; committee: number };
export type StripPhoto = { id: string; image_url: string; alt: string; width: number | null; height: number | null; album_slug: string };

/** Everything the home page needs, loaded in parallel. Each part degrades to empty on error. */
export async function getHomeData() {
  const [{ blocks, stats }, events, committee, announcements, strip] = await Promise.all([
    loadBlocksAndStats(),
    getEvents(),
    getCommittee(),
    getAnnouncements(3, { publicOnly: true }),
    galleryStrip(),
  ]);
  const s = stats?.[0];
  return {
    blocks: Object.fromEntries(blocks.map((b) => [b.id, b])) as Record<string, HomeBlock | undefined>,
    stats: s ? (Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Number(v)])) as SiteStats) : null,
    upcoming: events.ok ? events.upcoming.filter((e) => e.status === "published").slice(0, 3) : [],
    past: events.ok ? events.past.filter((e) => e.status === "published").slice(0, 3) : [],
    committee: committee.ok ? { rows: committee.rows.slice(0, 3), termLabel: committee.termLabel, count: committee.count } : null,
    announcements,
    strip,
  };
}

/** About/Join blocks and the public counts. Cached; a failed part is logged and left empty (not cached as empty). */
const loadBlocksAndStatsCached = publicCached(async () => {
  const supabase = createPublicClient();
  const [blocks, stats] = await Promise.all([supabase.from("home_blocks").select("id, title, body"), supabase.rpc("site_stats")]);
  if (blocks.error || stats.error) throw new Error(`[home] ${blocks.error ? "blocks" : "stats"} failed: ${(blocks.error ?? stats.error)!.message}`);
  return { blocks: (blocks.data ?? []) as HomeBlock[], stats: stats.data as Record<string, number | string>[] | null };
}, "home-blocks-stats", ["home"]);

async function loadBlocksAndStats() {
  try {
    return await loadBlocksAndStatsCached();
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    return { blocks: [] as HomeBlock[], stats: null };
  }
}

/** Latest photos from published albums (explicit status filter, so managers never see drafts here). Cached. */
const galleryStrip = (limit = 12) => loadGalleryStrip(limit).catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  return [] as StripPhoto[];
});
const loadGalleryStrip = publicCached(async (limit: number): Promise<StripPhoto[]> => {
  const supabase = createPublicClient();
  const { data: albums, error } = await supabase.from("gallery_albums").select("id, slug")
    .eq("status", "published").order("taken_on", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false }).limit(6);
  if (error) throw new Error(`[home] gallery strip failed: ${error.message}`);
  if (!albums?.length) return [];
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
}, "home-gallery-strip", ["gallery", "home"]);
