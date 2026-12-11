/**
 * site_settings.idle_timeout_minutes for middleware, without a database call:
 * /api/session and the sign-in callback store it in an HMAC-signed, httpOnly
 * cookie (key = SUPABASE_SECRET_KEY), so it can't be forged to stretch the
 * limit. Missing or invalid → middleware uses the default. Edge-safe (Web Crypto).
 */
export const IDLE_SETTING_COOKIE = "dsc_idle_setting";

async function hmac(text: string): Promise<string | null> {
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret) return null;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`idle:${text}`)));
  return btoa(String.fromCharCode(...sig)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function signIdleSetting(minutes: number): Promise<string | null> {
  const m = String(Math.max(1, Math.floor(minutes)));
  const sig = await hmac(m);
  return sig ? `${m}.${sig}` : null;
}

export async function readIdleSetting(value: string | undefined): Promise<number | null> {
  const [m, sig] = (value ?? "").split(".");
  if (!m || !sig || !/^\d+$/.test(m)) return null;
  return sig === (await hmac(m)) ? Number(m) : null;
}

export const idleCookieOptions = { path: "/", httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", maxAge: 8 * 86_400 };
