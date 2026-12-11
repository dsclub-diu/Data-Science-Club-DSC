import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

// Let next/image optimise (resize, WebP/AVIF) photos served from our own
// Supabase Storage. Images at any other URL are rendered unoptimised.
const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL) : null;

const nextConfig: NextConfig = {
  // The member area and committee tools moved under /dashboard. Old links
  // (emails, bookmarks, QR codes printed on ID cards: /ec/verify/<code>) keep working.
  async redirects() {
    return [
      { source: "/profile", destination: "/dashboard/profile", permanent: true },
      { source: "/id-card/:path*", destination: "/dashboard/id-card/:path*", permanent: true },
      { source: "/resources", destination: "/dashboard/resources", permanent: true },
      { source: "/groups/:path*", destination: "/dashboard/groups/:path*", permanent: true },
      { source: "/ec", destination: "/dashboard", permanent: true },
      { source: "/ec/resources", destination: "/dashboard/moderation", permanent: true },
      { source: "/ec/:page(approvals|announce|email|verify)/:path*", destination: "/dashboard/:page/:path*", permanent: true },
    ];
  },
  images: {
    remotePatterns: supabase
      ? [
          {
            protocol: supabase.protocol.replace(":", "") as "http" | "https",
            hostname: supabase.hostname,
            port: supabase.port,
            pathname: "/storage/v1/object/public/**",
          },
        ]
      : [],
  },
};

// Separate output folders, so nothing overwrites a running dev server's files:
//   next dev --turbopack -> .next-dev          (npm run dev; a `next build` or another server can't corrupt it)
//   next dev (webpack)   -> .next-dev-webpack  (the two bundlers' outputs must never mix)
//   next build / start   -> .next              (what Vercel uses; unchanged)
//   e2e runner           -> .next-e2e          (tests/run-e2e.mjs sets E2E_DIST_DIR; never set for normal use)
const E2E_DIST_DIR = process.env.E2E_DIST_DIR;
if (E2E_DIST_DIR !== undefined && !/^\.next-e2e(-[\w-]+)?$/.test(E2E_DIST_DIR)) {
  throw new Error(`E2E_DIST_DIR must be .next-e2e or .next-e2e-<name>, got "${E2E_DIST_DIR}"`);
}

export default function config(phase: string): NextConfig {
  const dev = phase === PHASE_DEVELOPMENT_SERVER;
  const distDir = E2E_DIST_DIR ?? (dev ? (process.env.TURBOPACK ? ".next-dev" : ".next-dev-webpack") : ".next");
  return { ...nextConfig, distDir };
}
