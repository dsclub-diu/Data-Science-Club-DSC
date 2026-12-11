import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  // /committee?term=X → the static /committee/term/X (URL in the address bar unchanged).
  const term = request.nextUrl.pathname === "/committee" ? request.nextUrl.searchParams.get("term") : null;
  if (term) {
    const url = request.nextUrl.clone();
    url.pathname = `/committee/term/${encodeURIComponent(term)}`;
    url.search = "";
    return NextResponse.rewrite(url);
  }
  return updateSession(request);
}

export const config = {
  matcher: [
    // Everything except static files and images.
    "/((?!_next/static|_next/image|favicon.ico|brand/|.*\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
