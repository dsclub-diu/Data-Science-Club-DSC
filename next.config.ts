import type { NextConfig } from "next";

// Let next/image optimise (resize, WebP/AVIF) photos served from our own
// Supabase Storage. Images at any other URL are rendered unoptimised.
const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL) : null;

const nextConfig: NextConfig = {
  // The e2e runner (tests/run-e2e.mjs) builds with fake env into its own folder so it never touches .next.
  ...(process.env.E2E_DIST_DIR ? { distDir: process.env.E2E_DIST_DIR } : {}),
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

export default nextConfig;
