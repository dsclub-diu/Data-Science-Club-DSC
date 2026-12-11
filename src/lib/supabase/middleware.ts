import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { readIdleSetting, IDLE_SETTING_COOKIE } from "@/lib/idle-cookie";
import { requirementFor } from "@/lib/permissions";
import {
  ABSOLUTE_DAYS, LAST_ACTIVE_COOKIE, SERVER_GRACE_SECONDS, authTimeFromJwt, idleMinutesFor, type SignedOutReason,
} from "@/lib/session-policy";

const hasAuthCookie = (request: NextRequest) => request.cookies.getAll().some((c) => /^sb-.+-auth-token/.test(c.name));

/**
 * Cheap checks only, no database calls:
 * - no Supabase auth cookie → nothing to refresh; protected pages redirect to sign-in;
 * - otherwise refresh the session cookie if the access token expired
 *   (auth.getSession(): reads the cookie, only calls Supabase Auth to refresh),
 *   enforce the 7-day absolute and idle limits, and send signed-out visitors of
 *   /dashboard and /admin to sign in.
 * Permissions are checked by the section layouts and every page (requireRoute),
 * which verify the user with Supabase; RLS enforces them in the database.
 */
export async function updateSession(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const required = requirementFor(pathname);

  if (!hasAuthCookie(request)) {
    return required ? signInRedirect(request, NextResponse.next({ request })) : NextResponse.next({ request });
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  // Reads the cookie; only talks to Supabase Auth when the access token needs a refresh.
  // Not a verification: the layouts/pages call getUser() and RLS checks the JWT.
  const { data: { session } } = await supabase.auth.getSession();

  if (session && !pathname.startsWith("/auth/")) {
    const reason = await expiredReason(session.access_token);
    if (reason) {
      await supabase.auth.signOut({ scope: "local" });
      const url = request.nextUrl.clone();
      url.pathname = "/";
      url.search = `?signed_out=${reason}`;
      const out = redirectWithCookies(url, response);
      out.cookies.delete(LAST_ACTIVE_COOKIE);
      return out;
    }
  }

  if (required && !session) return signInRedirect(request, response);
  return response;

  async function expiredReason(accessToken: string): Promise<SignedOutReason | null> {
    const now = Date.now();
    // Absolute: 7 days since the user last authenticated (amr in the access token). Refreshes don't reset it.
    const authAt = authTimeFromJwt(accessToken);
    if (authAt && now - authAt * 1000 > ABSOLUTE_DAYS * 86_400_000) return "expired";

    // Idle: last activity recorded by the client (IdleGuard) in any tab.
    const last = Number(request.cookies.get(LAST_ACTIVE_COOKIE)?.value);
    if (!Number.isFinite(last) || last <= 0) return null; // not tracked yet; the client starts it
    const idleMs = now - last;
    if (idleMs < 60_000) return null;
    const setting = await readIdleSetting(request.cookies.get(IDLE_SETTING_COOKIE)?.value);
    const minutes = idleMinutesFor(pathname, setting);
    return idleMs > (minutes * 60 + SERVER_GRACE_SECONDS) * 1000 ? "idle" : null;
  }

  function signInRedirect(req: NextRequest, from: NextResponse) {
    const url = req.nextUrl.clone();
    // Home with a "sign in to continue" notice; signing in returns to the page they wanted.
    url.pathname = "/";
    url.search = `?signin=1&next=${encodeURIComponent(pathname + search)}`;
    return redirectWithCookies(url, from);
  }
}

/** Redirect while keeping any refreshed auth cookies. */
function redirectWithCookies(url: URL, from: NextResponse) {
  const redirect = NextResponse.redirect(url);
  from.cookies.getAll().forEach((c) => redirect.cookies.set(c));
  return redirect;
}
