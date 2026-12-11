/**
 * Session timeouts (edge-safe: used by middleware and the client IdleGuard).
 *
 * - Idle: signed out after `idle_timeout_minutes` (site_settings, default 30)
 *   without mouse/keyboard/scroll/touch activity in any tab. /admin pages use
 *   at most ADMIN_IDLE_MINUTES. Activity is shared between tabs through the
 *   LAST_ACTIVE_COOKIE (also read by middleware, so a closed laptop opened
 *   hours later is signed out on the first request) and a BroadcastChannel.
 * - Absolute: a sign-in is good for ABSOLUTE_DAYS, active or not (middleware,
 *   from the access token's `amr` authentication time).
 */
export const DEFAULT_IDLE_MINUTES = 30;
export const ADMIN_IDLE_MINUTES = 15;
export const ABSOLUTE_DAYS = 7;
export const WARN_SECONDS = 60;
/** Extra slack for the server check, so the client's own sign-out wins the race. */
export const SERVER_GRACE_SECONDS = 30;

export const LAST_ACTIVE_COOKIE = "dsc_last_active";
export const SESSION_CHANNEL = "dsc-session";

export const isAdminPath = (pathname: string) => pathname === "/admin" || pathname.startsWith("/admin/");

/** Idle limit in minutes for a page. */
export function idleMinutesFor(pathname: string, settingMinutes: number | null | undefined): number {
  const base = settingMinutes && settingMinutes >= 5 ? settingMinutes : DEFAULT_IDLE_MINUTES;
  return isAdminPath(pathname) ? Math.min(base, ADMIN_IDLE_MINUTES) : base;
}

/** `?signed_out=` reasons shown as a notice on the home page. */
export const SIGNED_OUT_MESSAGES = {
  idle: "Signed out for inactivity.",
  expired: "Your session expired after 7 days. Please sign in again.",
} as const;
export type SignedOutReason = keyof typeof SIGNED_OUT_MESSAGES;

/** Latest authentication time (seconds) from a Supabase access token's `amr` claim, or null. */
export function authTimeFromJwt(token: string | null | undefined): number | null {
  if (!token) return null;
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const json = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=")));
    const times = Array.isArray(json.amr) ? json.amr.map((a: { timestamp?: unknown }) => Number(a?.timestamp)).filter(Number.isFinite) : [];
    return times.length ? Math.max(...times) : null;
  } catch {
    return null;
  }
}
