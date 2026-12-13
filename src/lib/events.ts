import "server-only";
import { cache } from "react";
import { createPublicClient, publicCached } from "@/lib/public-cache";

export type ClubEvent = {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  description: string | null;
  starts_at: string;
  ends_at: string;
  location: string | null;
  online_url: string | null;
  registration_url: string | null;
  cover_image_url: string | null;
  all_day: boolean;
  status: "published" | "cancelled";
};

const COLUMNS =
  "id, slug, title, summary, description, starts_at, ends_at, location, online_url, registration_url, cover_image_url, all_day, status";
/** Public pages never show drafts, even to managers (RLS would let them see drafts). */
const PUBLIC_STATUSES = ["published", "cancelled"];
const PAST_LIMIT = 24;

export type EventsList =
  | { ok: true; upcoming: ClubEvent[]; past: ClubEvent[] }
  | { ok: false };

/**
 * Upcoming (incl. happening now; published + cancelled, so attendees see a cancellation) soonest first;
 * recent past events (published only) newest first. Cached (public).
 */
const loadEvents = publicCached(async () => {
  const supabase = createPublicClient();
  const iso = new Date().toISOString();
  const [upcoming, past] = await Promise.all([
    supabase.from("events").select(COLUMNS).in("status", PUBLIC_STATUSES).gte("ends_at", iso).order("starts_at", { ascending: true }),
    supabase.from("events").select(COLUMNS).eq("status", "published").lt("ends_at", iso).order("starts_at", { ascending: false }).limit(PAST_LIMIT),
  ]);
  if (upcoming.error || past.error) throw new Error(`[events] load failed: ${(upcoming.error ?? past.error)?.message}`);
  return { upcoming: upcoming.data as ClubEvent[], past: past.data as ClubEvent[] };
}, "events", ["events", "home"]);

export async function getEvents(): Promise<EventsList> {
  try {
    return { ok: true, ...(await loadEvents()) };
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    return { ok: false };
  }
}

const loadEventBySlug = publicCached(async (slug: string): Promise<ClubEvent | null> => {
  const { data, error } = await createPublicClient().from("events").select(COLUMNS).eq("slug", slug).in("status", PUBLIC_STATUSES).maybeSingle();
  if (error) {
    console.error("[events] load by slug failed:", error.message);
    throw new Error("Failed to load event");
  }
  return data as ClubEvent | null;
}, "event-by-slug", ["events"]);

/** One public event by slug; null if missing/draft. Per-request cache so metadata + page share one lookup. */
export const getEventBySlug = cache((slug: string) => loadEventBySlug(slug));
