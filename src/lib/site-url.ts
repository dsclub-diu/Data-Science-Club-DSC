/** The live site, used only if nothing else is configured in production (and an error is logged). */
export const PRODUCTION_SITE_URL = "https://dsclub-diu.vercel.app";

const LOCAL = /^https?:\/\/(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1\])(:\d+)?(\/|$)/i;

let warned = false;
function warnOnce(msg: string) {
  if (warned) return;
  warned = true;
  console.error(`[site-url] ${msg}`);
}

/**
 * Absolute site origin (no trailing slash) for every link that leaves the app:
 * ID card QR codes, verify URLs, email links, OAuth redirect fallback.
 *
 * 1. SITE_URL
 * 2. VERCEL_PROJECT_PRODUCTION_URL (the project's production domain, set by Vercel; not
 *    VERCEL_URL, which is one deployment's own URL)
 * 3. http://localhost:3000 outside production.
 *
 * In production (VERCEL_ENV=production) it never returns a localhost origin: a
 * localhost or missing value logs an error and falls back to the production domain.
 */
export function siteUrl(): string {
  const env = process.env;
  const fromVercel = env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL.replace(/^https?:\/\//, "")}` : "";
  const configured = (env.SITE_URL || fromVercel).trim().replace(/\/+$/, "");
  if (env.VERCEL_ENV !== "production") return configured || "http://localhost:3000";

  if (configured && !LOCAL.test(configured)) return configured;
  const fallback = fromVercel && !LOCAL.test(fromVercel) ? fromVercel.replace(/\/+$/, "") : PRODUCTION_SITE_URL;
  warnOnce(configured
    ? `SITE_URL is "${configured}" in production; links and QR codes use ${fallback} instead. Fix SITE_URL in the Vercel project settings.`
    : `SITE_URL is not set in production; links and QR codes use ${fallback}.`);
  return fallback;
}

/** Public URL a card's QR code opens: the public verify page (src/app/(public)/verify/[code]). */
export const verifyUrl = (code: string) => `${siteUrl()}/verify/${code}`;
