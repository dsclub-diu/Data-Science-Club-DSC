import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { revalidatePath, revalidateTag, unstable_cache } from "next/cache";

/**
 * Shared cache for public page data (home sections, committee, events, gallery,
 * public announcements). The data is the same for every visitor (public pages
 * filter status explicitly), so it's read once with a cookie-free anonymous
 * client and reused for PUBLIC_CACHE_SECONDS (default 300) instead of querying on
 * every request. Admin and member edits call revalidatePublic() so changes show
 * at once. Failures throw inside the cached function, so they're never cached.
 *
 * The public pages themselves are static/ISR (export const revalidate = 300):
 * revalidatePublic() also drops the cached pages (tags + revalidatePath).
 *
 * PUBLIC_CACHE_SECONDS=0 turns caching off (the e2e runner does, because it
 * changes the database directly between page loads; it also purges the static
 * pages after each write through the e2e-only /api/e2e/revalidate).
 */
export type PublicArea = "events" | "gallery" | "committee" | "announcements" | "home" | "verify";
const tag = (a: PublicArea) => `public:${a}`;

function cacheSeconds() {
  const n = Number(process.env.PUBLIC_CACHE_SECONDS ?? 300);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 300;
}

export function publicCached<A extends unknown[], R>(fn: (...args: A) => Promise<R>, key: string, areas: PublicArea[]) {
  const cached = unstable_cache(fn, [`public:${key}`], { revalidate: Math.max(1, cacheSeconds()), tags: areas.map(tag) });
  return (...args: A): Promise<R> => (cacheSeconds() === 0 ? fn(...args) : cached(...args));
}

/** Drop cached public data after an edit, so the next visitor sees it straight away. */
const PATHS: Record<PublicArea, [string, "page" | "layout"][]> = {
  events: [["/", "page"], ["/events", "layout"]],
  gallery: [["/", "page"], ["/gallery", "layout"], ["/events", "layout"]],
  // Positions show on the public verify page too.
  committee: [["/", "page"], ["/committee", "layout"], ["/verify/[code]", "page"]],
  announcements: [["/", "page"], ["/announcements", "page"]],
  home: [["/", "page"]],
  // Every cached /verify/<code> page (membership status, name, photo, verify code).
  verify: [["/verify/[code]", "page"]],
};

export function revalidatePublic(...areas: PublicArea[]) {
  for (const a of areas) {
    revalidateTag(tag(a));
    for (const [p, type] of PATHS[a]) revalidatePath(p, type);
  }
}

/** Anonymous Supabase client (publishable key, no cookies): exactly what a signed-out visitor may read. */
export function createPublicClient() {
  return createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
}
