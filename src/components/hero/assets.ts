/**
 * Hero assets in /public/brand, extracted from the base64 blobs in reference/hero.html.
 * *-dark.png files are the "lifted" dark-mode versions (greys -> light grey, deep
 * brand blue brightened), precomputed with the reference's dscLift() rule.
 */
export const HERO_ASSETS = {
  /** Sharp logo, crossfaded over the particles (also shown by the loader). */
  logo: "/brand/hero-logo.png",
  logoDark: "/brand/hero-logo-dark.png",
  /** Small logo the particles sample their target positions/colours from. */
  logoSample: "/brand/hero-logo-sample.png",
  /** "IN DATA we trust" artwork (also the site-wide watermark). */
  end: "/brand/in-data-we-trust.png",
  endDark: "/brand/in-data-we-trust-dark.png",
  endSample: "/brand/hero-end-sample.png",
  /** Mural brain pixels: 6 bytes each (x, y, r, g, b, depth). */
  brain: "/brand/hero-brain.bin",
} as const;

/** Intrinsic size of the logo image (loader keeps its aspect ratio). */
export const LOGO_SIZE = { w: 1952, h: 788 } as const;
