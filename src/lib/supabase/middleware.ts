import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { deniedRedirect, parseAccess, requirementFor, satisfies } from "@/lib/permissions";
import {
  ABSOLUTE_DAYS, LAST_ACTIVE_COOKIE, SERVER_GRACE_SECONDS, authTimeFromJwt, idleMinutesFor, type SignedOutReason,
} from "@/lib/session-policy";

/** site_settings.idle_timeout_minutes, cached per server instance for a minute. */
let idleSetting: { value: number | null; at: number } | null = null;

/**
 * Refreshes the Supabase session cookie on every request, enforces the idle
 * and 7-day session limits, and gates /dashboard and /admin by permissions.
 */
export async function updateSession(request: NextRequest) {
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
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // Do not put code between createServerClient and getUser():
  // getUser() revalidates the token with Supabase Auth and refreshes it.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname, search } = request.nextUrl;

  // Session limits. Skipped on /auth/* so a fresh sign-in is never cut off.
  if (user && !pathname.startsWith("/auth/")) {
    const reason = await expiredReason();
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

  const required = requirementFor(pathname);
  if (!required) return response;

  if (!user) {
    const url = request.nextUrl.clone();
    // Home with a "sign in to continue" notice; signing in returns to the page they wanted.
    url.pathname = "/";
    url.search = `?signin=1&next=${encodeURIComponent(pathname + search)}`;
    return redirectWithCookies(url, response);
  }

  if (Object.keys(required).length > 0) {
    const { data } = await supabase.rpc("my_access");
    const access = parseAccess(data);
    if (!satisfies(access, required)) {
      return redirectWithCookies(new URL(deniedRedirect(access), request.url), response);
    }
  }

  return response;

  async function expiredReason(): Promise<SignedOutReason | null> {
    const now = Date.now();
    // Absolute: 7 days since the user last authenticated (amr in the access
    // token; falls back to last_sign_in_at). Token refreshes don't reset it.
    const { data: { session } } = await supabase.auth.getSession();
    const authAt = authTimeFromJwt(session?.access_token) ?? (user?.last_sign_in_at ? Date.parse(user.last_sign_in_at) / 1000 : null);
    if (authAt && now - authAt * 1000 > ABSOLUTE_DAYS * 86_400_000) return "expired";

    // Idle: last activity recorded by the client (IdleGuard) in any tab.
    const last = Number(request.cookies.get(LAST_ACTIVE_COOKIE)?.value);
    if (!Number.isFinite(last) || last <= 0) return null; // not tracked yet; the client starts it
    const idleMs = now - last;
    if (idleMs < 5 * 60_000) return null; // below any possible limit: skip the settings lookup
    const minutes = idleMinutesFor(pathname, await idleTimeoutSetting());
    return idleMs > (minutes * 60 + SERVER_GRACE_SECONDS) * 1000 ? "idle" : null;
  }

  async function idleTimeoutSetting(): Promise<number | null> {
    if (idleSetting && Date.now() - idleSetting.at < 60_000) return idleSetting.value;
    const { data } = await supabase.from("site_settings").select("idle_timeout_minutes").maybeSingle();
    const value = (data as { idle_timeout_minutes?: number } | null)?.idle_timeout_minutes ?? null;
    idleSetting = { value, at: Date.now() };
    return value;
  }
}

/** Redirect while keeping any refreshed auth cookies. */
function redirectWithCookies(url: URL, from: NextResponse) {
  const redirect = NextResponse.redirect(url);
  from.cookies.getAll().forEach((c) => redirect.cookies.set(c));
  return redirect;
}
