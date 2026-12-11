import { NextResponse } from "next/server";
import { IDLE_SETTING_COOKIE, idleCookieOptions, signIdleSetting } from "@/lib/idle-cookie";
import { getSessionView } from "@/lib/session-view-server";

export const dynamic = "force-dynamic";

/**
 * The signed-in parts of the page for static public pages (see SessionView).
 * Private, never cached. Also refreshes the signed idle-setting cookie that
 * middleware reads instead of querying site_settings.
 */
export async function GET() {
  const view = await getSessionView();
  const res = NextResponse.json(view, { headers: { "Cache-Control": "private, no-store" } });
  if (view.signedIn) {
    const signed = await signIdleSetting(view.idleMinutes);
    if (signed) res.cookies.set(IDLE_SETTING_COOKIE, signed, idleCookieOptions);
  }
  return res;
}
