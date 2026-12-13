import Image from "next/image";
import { WATERMARK_ID } from "@/lib/watermark";

/**
 * Faint "IN DATA we trust" mark fixed behind every page (purely decorative).
 *
 * Its geometry is driven by CSS variables (see .wm-art in globals.css):
 *   --wm-t       0 = hero artwork (full opacity), 1 = resting watermark (default)
 *   --wm-size-t  same for size (stays 0 with reduced motion: fade only)
 *   --wm-on      0 hides it (while the home hero's WebGL canvas owns the artwork)
 * At --wm-t: 0 it sits exactly where the hero's WebGL end artwork is drawn,
 * so the home page hands off from canvas to watermark with no jump.
 */
export function Watermark() {
  return (
    <div
      id={WATERMARK_ID}
      aria-hidden
      className="pointer-events-none fixed inset-x-0 top-0 -z-10 grid h-dvh place-items-center [container-type:size]"
    >
      {/* Original files (unoptimized: must stay pixel-identical to the hero's end artwork). Not
          preloaded: lazy images hidden with display:none are never fetched, so each visitor only
          downloads the one for their theme (~330 kB instead of ~670 kB on every page). */}
      <div className="wm-art">
        {/* lazy: the hidden theme variant (display:none) is then never downloaded. */}
        <Image src="/brand/in-data-we-trust-1024.webp" alt="" width={1024} height={439} unoptimized loading="lazy" className="block h-auto w-full dark:hidden" />
        <Image src="/brand/in-data-we-trust-dark-1024.webp" alt="" width={1024} height={439} unoptimized loading="lazy" className="hidden h-auto w-full dark:block" />
      </div>
    </div>
  );
}
