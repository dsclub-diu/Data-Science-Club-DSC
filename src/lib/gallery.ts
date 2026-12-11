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

/**
 * Published albums that have photos, newest first. The status filter is
 * explicit so gallery managers (whom RLS lets see drafts) never see drafts here.
 * All gallery reads are public and cached (see public-cache.ts).
 */
const loadAlbums = publicCached(async () => {
  const { data, error } = await createPublicClient().from("gallery_album_cards").select(CARD_COLUMNS)
    .eq("status", "published").gt("photo_count", 0)
    .order("taken_on", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false });
  if (error) throw new Error(`[gallery] load failed: ${error.message}`);
  return data as AlbumCard[];
}, "albums", ["gallery"]);

export async function getAlbums(): Promise<{ ok: true; albums: AlbumCard[] } | { ok: false }> {
  try {
    return { ok: true, albums: await loadAlbums() };
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    return { ok: false };
  }
}

const loadAlbumBySlug = publicCached(async (slug: string): Promise<AlbumCard | null> => {
  const { data, error } = await createPublicClient().from("gallery_album_cards").select(CARD_COLUMNS)
    .eq("slug", slug).eq("status", "published").maybeSingle();
  if (error) throw new Error(`[gallery] album load failed: ${error.message}`);
  return data as AlbumCard | null;
}, "album-by-slug", ["gallery"]);

/** One published album by slug; null if missing/draft. Per-request cache so metadata + page share one lookup. */
export const getAlbumBySlug = cache((slug: string) => loadAlbumBySlug(slug));

export const getAlbumPhotos = publicCached(async (albumId: string): Promise<GalleryPhoto[]> => {
  const { data, error } = await createPublicClient().from("gallery_photos").select("id, image_url, width, height, alt, caption")
    .eq("album_id", albumId).order("sort_order", { ascending: true }).order("created_at", { ascending: true });
  if (error) throw new Error(`[gallery] photos load failed: ${error.message}`);
  return data as GalleryPhoto[];
}, "album-photos", ["gallery"]);

const loadAlbumsForEvent = publicCached(async (eventId: string) => {
  const { data, error } = await createPublicClient().from("gallery_album_cards").select("slug, title, photo_count")
    .eq("event_id", eventId).eq("status", "published").gt("photo_count", 0)
    .order("taken_on", { ascending: false, nullsFirst: false });
  if (error) throw new Error(`[gallery] event albums failed: ${error.message}`);
  return data as Pick<AlbumCard, "slug" | "title" | "photo_count">[];
}, "albums-for-event", ["gallery", "events"]);

/** Published albums (with photos) for an event, for the event page. Never throws. */
export async function getAlbumsForEvent(eventId: string): Promise<Pick<AlbumCard, "slug" | "title" | "photo_count">[]> {
  try {
    return await loadAlbumsForEvent(eventId);
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    return [];
  }
}
