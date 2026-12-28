import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isCardHolder, parseAccess, safeNextPath } from "@/lib/permissions";
import { LAST_ACTIVE_COOKIE } from "@/lib/session-policy";
import { IDLE_SETTING_COOKIE, idleCookieOptions, signIdleSetting } from "@/lib/idle-cookie";
import { getSiteSettings } from "@/lib/membership-server";

/** OAuth redirect target: exchanges the ?code for a session cookie. */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  let next = safeNextPath(searchParams.get("next"));

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      // A fresh sign-in starts the idle clock now (an old value would sign them straight out).
      (await cookies()).set(LAST_ACTIVE_COOKIE, String(Date.now()), {
        path: "/", sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 8 * 86_400,
      });
      // The idle limit for middleware (signed; no database call there).
      const signed = await signIdleSetting((await getSiteSettings()).idle_timeout_minutes);
      if (signed) (await cookies()).set(IDLE_SETTING_COOKIE, signed, idleCookieOptions);
      // Members signing in from the home or join page go straight to their dashboard.
      if (next === "/" || next === "/join") {
        const { data: access } = await supabase.rpc("my_access");
        if (isCardHolder(parseAccess(access))) next = "/dashboard";
      }
      // Behind a proxy/load balancer (e.g. Vercel) the public host differs.
      const forwardedHost = request.headers.get("x-forwarded-host");
      const isLocal = process.env.NODE_ENV === "development";
      if (!isLocal && forwardedHost) {
        return NextResponse.redirect(`https://${forwardedHost}${next}`);
      }
      return NextResponse.redirect(`${origin}${next}`);
    }
  }

  return NextResponse.redirect(`${origin}/auth/error`);
}
