import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { parseAccess, requirementFor, satisfies } from "@/lib/permissions";

/**
 * Refreshes the Supabase session cookie on every request and gates
 * protected routes by sign-in and permissions.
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
  const required = requirementFor(pathname);
  if (!required) return response;

  if (!user) {
    const url = request.nextUrl.clone();
    url.pathname = "/join";
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return redirectWithCookies(url, response);
  }

  const needsPermissions = Object.keys(required).length > 0;
  if (needsPermissions) {
    const { data } = await supabase.rpc("my_access");
    if (!satisfies(parseAccess(data), required)) {
      const url = request.nextUrl.clone();
      url.pathname = "/dashboard";
      url.search = "?denied=1";
      return redirectWithCookies(url, response);
    }
  }

  return response;
}

/** Redirect while keeping any refreshed auth cookies. */
function redirectWithCookies(url: URL, from: NextResponse) {
  const redirect = NextResponse.redirect(url);
  from.cookies.getAll().forEach((c) => redirect.cookies.set(c));
  return redirect;
}
