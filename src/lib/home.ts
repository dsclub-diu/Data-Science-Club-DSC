import "server-only";
import { getAnnouncements } from "@/lib/announcements";
import { getCommittee } from "@/lib/committee";
import { getEvents } from "@/lib/events";
import { GENERAL_SLUG, getLatestPhotos } from "@/lib/gallery";
import { createPublicClient, publicCached } from "@/lib/public-cache";

export type HomeBlock = { id: string; title: string; body: string };
export type SiteStats = { members: number; alumni: number; events_held: number; upcoming_events: number; photos: number; committee: number };
export type StripPhoto = { id: string; image_url: string; alt: string; caption: string | null; width: number | null; height: number | null; block_slug: string };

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
    committee: committee.ok ? { rows: committee.rows, termLabel: committee.termLabel, count: committee.count } : null,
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

/** Latest visible photos (newest taken_on first), each linking to its gallery block. Cached. */
const galleryStrip = async (limit = 12): Promise<StripPhoto[]> => {
  try {
    return (await getLatestPhotos(limit)).map((p) => ({
      id: p.id, image_url: p.image_url, alt: p.alt, caption: p.caption, width: p.width, height: p.height,
      block_slug: p.event_slug ?? p.album_slug ?? GENERAL_SLUG,
    }));
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    return [];
  }
};
