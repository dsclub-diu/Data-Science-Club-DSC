/**
 * Hero assets in /public/brand, extracted from the base64 blobs in reference/hero.html.
 * *-dark.png files are the "lifted" dark-mode versions (greys -> light grey, deep
 * brand blue brightened), precomputed with the reference's dscLift() rule.
 * Display textures are 1024px-wide WebP copies of the PNGs (textures capped at 1024px);
 * framing comes from the small *-sample.png files, so the size doesn't change the look.
 */
export const HERO_ASSETS = {
  /** Sharp logo, crossfaded over the particles (also shown by the loader). */
  logo: "/brand/hero-logo-1024.webp",
  logoDark: "/brand/hero-logo-dark-1024.webp",
  /** Small logo the particles sample their target positions/colours from. */
  logoSample: "/brand/hero-logo-sample.png",
  /** "IN DATA we trust" artwork (also the site-wide watermark). */
  end: "/brand/in-data-we-trust-1024.webp",
  endDark: "/brand/in-data-we-trust-dark-1024.webp",
  endSample: "/brand/hero-end-sample.png",
  /** Mural brain pixels: 6 bytes each (x, y, r, g, b, depth). */
  brain: "/brand/hero-brain.bin",
} as const;

/** Intrinsic size of the logo image (loader keeps its aspect ratio). */
export const LOGO_SIZE = { w: 1024, h: 413 } as const;
