import "server-only";
import { cache } from "react";
import { createPublicClient, publicCached } from "@/lib/public-cache";

export type AlbumCard = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  taken_on: string | null;
  event_id: string | null;
  event_slug: string | null;
  event_title: string | null;
  photo_count: number;
  cover_url: string | null;
  cover_alt: string | null;
  cover_width: number | null;
  cover_height: number | null;
};

export type GalleryPhoto = {
  id: string;
  image_url: string;
  width: number | null;
  height: number | null;
  alt: string;
  caption: string | null;
};

const CARD_COLUMNS =
  "id, slug, title, description, taken_on, event_id, event_slug, event_title, photo_count, cover_url, cover_alt, cover_width, cover_height";

const loadAlbumBySlug = publicCached(async (slug: string): Promise<AlbumCard | null> => {
  const { data, error } = await createPublicClient().from("gallery_album_cards").select(CARD_COLUMNS)
    .eq("slug", slug).eq("status", "published").maybeSingle();
  if (error) throw new Error(`[gallery] album load failed: ${error.message}`);
  return data as AlbumCard | null;
}, "album-by-slug", ["gallery"]);

/** One published album by slug; null if missing/draft. Per-request cache so metadata + page share one lookup. */
export const getAlbumBySlug = cache((slug: string) => loadAlbumBySlug(slug));

// ---------------------------------------------------------------------------
// Photo feed (migration 028): one table behind event photos, gallery blocks and
// Featured. Public pages filter public_visible explicitly, so gallery managers
// (whom RLS shows everything) never see hidden photos there.
// ---------------------------------------------------------------------------
export type FeedPhoto = GalleryPhoto & {
  taken_on: string;
  featured_order: number | null;
  event_id: string | null;
  event_slug: string | null;
  event_title: string | null;
  album_id: string | null;
  album_slug: string | null;
  album_title: string | null;
};

export type GalleryBlock = {
  kind: "event" | "album" | "general";
  slug: string;
  title: string;
  /** Newest taken_on in the block (blocks sort by it). */
  date: string;
  event_slug: string | null;
  album_id: string | null;
  photos: FeedPhoto[];
};

export const GENERAL_SLUG = "general";
const FEED_COLUMNS = "id, image_url, width, height, alt, caption, taken_on, featured_order, event_id, event_slug, event_title, album_id, album_slug, album_title";
/** Newest first by date; within a day, the manual order, then upload order. Never upload order alone. */
const byDate = <Q extends { order: (c: string, o: { ascending: boolean }) => Q }>(q: Q) =>
  q.order("taken_on", { ascending: false }).order("sort_order", { ascending: true }).order("created_at", { ascending: true });

/** taken_on as a plain "YYYY-MM-DD" (some drivers send a full timestamp for a date). */
const normalize = (rows: FeedPhoto[]) => rows.map((p) => ({ ...p, taken_on: String(p.taken_on).slice(0, 10) }));

const loadFeed = publicCached(async (): Promise<FeedPhoto[]> => {
  const { data, error } = await byDate(createPublicClient().from("gallery_photo_feed").select(FEED_COLUMNS).eq("public_visible", true)).limit(2000);
  if (error) throw new Error(`[gallery] feed failed: ${error.message}`);
  return normalize(data as FeedPhoto[]);
}, "photo-feed", ["gallery", "events"]);

/** Group photos: one block per event, per album without an event, and "General" for the rest. Newest block first. */
export function groupBlocks(photos: FeedPhoto[]): GalleryBlock[] {
  const blocks = new Map<string, GalleryBlock>();
  for (const p of photos) {
    const key = p.event_id ? `e:${p.event_id}` : p.album_id ? `a:${p.album_id}` : "general";
    let b = blocks.get(key);
    if (!b) {
      b = p.event_id
        ? { kind: "event", slug: p.event_slug!, title: p.event_title!, date: p.taken_on, event_slug: p.event_slug, album_id: null, photos: [] }
        : p.album_id
          ? { kind: "album", slug: p.album_slug!, title: p.album_title!, date: p.taken_on, event_slug: null, album_id: p.album_id, photos: [] }
          : { kind: "general", slug: GENERAL_SLUG, title: "General", date: p.taken_on, event_slug: null, album_id: null, photos: [] };
      blocks.set(key, b);
    }
    b.photos.push(p);
    if (p.taken_on > b.date) b.date = p.taken_on;
  }
  return [...blocks.values()].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.title.localeCompare(b.title)));
}

export type GalleryOverview = { ok: true; blocks: GalleryBlock[]; featured: FeedPhoto[] } | { ok: false };

/** /gallery: blocks (newest first) + up to 12 featured photos in their set order. */
export async function getGalleryOverview(): Promise<GalleryOverview> {
  try {
    const feed = await loadFeed();
    const featured = feed.filter((p) => p.featured_order !== null).sort((a, b) => a.featured_order! - b.featured_order!).slice(0, 12);
    return { ok: true, blocks: groupBlocks(feed), featured };
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    return { ok: false };
  }
}

/** One block by slug (event slug, album slug or "general"); null if none has visible photos. Throws on load errors. */
export const getGalleryBlock = cache(async (slug: string) => groupBlocks(await loadFeed()).find((b) => b.slug === slug) ?? null);

const loadEventPhotos = publicCached(async (eventId: string): Promise<FeedPhoto[]> => {
  const { data, error } = await byDate(createPublicClient().from("gallery_photo_feed").select(FEED_COLUMNS).eq("event_id", eventId).eq("public_visible", true));
  if (error) throw new Error(`[gallery] event photos failed: ${error.message}`);
  return normalize(data as FeedPhoto[]);
}, "event-photos", ["gallery", "events"]);

/** Visible photos of one event, for the event page. Never throws. */
export async function getEventPhotos(eventId: string): Promise<FeedPhoto[]> {
  try {
    return await loadEventPhotos(eventId);
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    return [];
  }
}

/** Latest visible photos for the home strip, each linking to its block. */
export async function getLatestPhotos(limit = 12): Promise<FeedPhoto[]> {
  return (await loadFeed()).slice(0, limit);
}
