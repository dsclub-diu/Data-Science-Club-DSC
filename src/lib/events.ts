import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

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
  status: "published" | "cancelled";
};

const COLUMNS =
  "id, slug, title, summary, description, starts_at, ends_at, location, online_url, registration_url, cover_image_url, status";
/** Public pages never show drafts, even to managers (RLS would let them see drafts). */
const PUBLIC_STATUSES = ["published", "cancelled"];
const PAST_LIMIT = 24;

export type EventsList =
  | { ok: true; upcoming: ClubEvent[]; past: ClubEvent[] }
  | { ok: false };

/** Upcoming (incl. happening now) soonest first; recent past events newest first. */
export async function getEvents(now = new Date()): Promise<EventsList> {
  const supabase = await createClient();
  const iso = now.toISOString();
  const [upcoming, past] = await Promise.all([
    supabase
      .from("events")
      .select(COLUMNS)
      .in("status", PUBLIC_STATUSES)
      .gte("ends_at", iso)
      .order("starts_at", { ascending: true }),
    supabase
      .from("events")
      .select(COLUMNS)
      .in("status", PUBLIC_STATUSES)
      .lt("ends_at", iso)
      .order("starts_at", { ascending: false })
      .limit(PAST_LIMIT),
  ]);
  if (upcoming.error || past.error) {
    console.error("[events] load failed:", (upcoming.error ?? past.error)?.message);
    return { ok: false };
  }
  return { ok: true, upcoming: upcoming.data as ClubEvent[], past: past.data as ClubEvent[] };
}

/** One public event by slug; null if missing/draft. Cached so metadata + page share one query. */
export const getEventBySlug = cache(async (slug: string): Promise<ClubEvent | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("events")
    .select(COLUMNS)
    .eq("slug", slug)
    .in("status", PUBLIC_STATUSES)
    .maybeSingle();
  if (error) {
    console.error("[events] load by slug failed:", error.message);
    throw new Error("Failed to load event");
  }
  return data as ClubEvent | null;
});
