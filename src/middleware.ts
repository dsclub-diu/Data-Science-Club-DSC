import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  // Only where the session matters on the server. Public pages are static and decide
  // signed-in UI on the client (GET /api/session, which runs this and refreshes the cookie).
  // /committee?term=X → /committee/term/X is a rewrite in next.config.ts.
  matcher: ["/dashboard/:path*", "/admin/:path*", "/auth/:path*", "/api/:path*"],
};
