/**
 * Only public Supabase Storage URLs are allowed through the next/image
 * optimiser (see images.remotePatterns in next.config.ts). Anything else is
 * rendered as-is with `unoptimized`.
 */
const base = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, "");
const STORAGE_PREFIX = base ? `${base}/storage/v1/object/public/` : null;

export function canOptimizeImage(url: string) {
  return STORAGE_PREFIX !== null && url.startsWith(STORAGE_PREFIX);
}
