import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { revalidateTag, unstable_cache } from "next/cache";

/**
 * Shared cache for public page data (home sections, committee, events, gallery,
 * public announcements). The data is the same for every visitor (public pages
 * filter status explicitly), so it's read once with a cookie-free anonymous
 * client and reused for PUBLIC_CACHE_SECONDS (default 60) instead of querying on
 * every request. Admin and member edits call revalidatePublic() so changes show
 * at once. Failures throw inside the cached function, so they're never cached.
 *
 * PUBLIC_CACHE_SECONDS=0 turns caching off (the e2e runner does, because it
 * changes the database directly between page loads).
 */
export type PublicArea = "events" | "gallery" | "committee" | "announcements" | "home";
const tag = (a: PublicArea) => `public:${a}`;

function cacheSeconds() {
  const n = Number(process.env.PUBLIC_CACHE_SECONDS ?? 60);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 60;
}

export function publicCached<A extends unknown[], R>(fn: (...args: A) => Promise<R>, key: string, areas: PublicArea[]) {
  const cached = unstable_cache(fn, [`public:${key}`], { revalidate: Math.max(1, cacheSeconds()), tags: areas.map(tag) });
  return (...args: A): Promise<R> => (cacheSeconds() === 0 ? fn(...args) : cached(...args));
}

/** Drop cached public data after an edit, so the next visitor sees it straight away. */
export function revalidatePublic(...areas: PublicArea[]) {
  for (const a of areas) revalidateTag(tag(a));
}

/** Anonymous Supabase client (publishable key, no cookies): exactly what a signed-out visitor may read. */
export function createPublicClient() {
  return createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
}
