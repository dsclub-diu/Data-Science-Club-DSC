"use server";

import { IDLE_SETTING_COOKIE } from "@/lib/idle-cookie";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { safeNextPath } from "@/lib/permissions";
import { siteUrl } from "@/lib/site-url";
import { createClient } from "@/lib/supabase/server";
import { LAST_ACTIVE_COOKIE, type SignedOutReason } from "@/lib/session-policy";

/**
 * Start Google sign-in straight away: build the OAuth URL on the server (the PKCE
 * verifier goes into a cookie) and send the browser to Google. Afterwards
 * /auth/callback returns them to `next` (the page they were on), or home.
 * Server-side, so the Supabase browser client isn't shipped to every page.
 */
export async function signInWithGoogle(formData: FormData) {
  const next = safeNextPath(String(formData.get("next") ?? ""), "/");
  // Same origin the browser is on (localhost, a preview or production). Supabase only
  // accepts redirect URLs from the project's allow-list, so a forged Origin can't misuse this.
  const origin = (await headers()).get("origin") ?? siteUrl();
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}` },
  });
  if (error || !data.url) redirect("/auth/error");
  redirect(data.url);
}

async function endSession() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  (await cookies()).delete(LAST_ACTIVE_COOKIE);
  (await cookies()).delete(IDLE_SETTING_COOKIE);
  // No revalidatePath: public pages are static and session-free; callers do a full page load.
}

// These end the session but don't redirect: a redirect from the action is rendered
// in the same request, which still carries the old auth cookie, so the next page
// would show the signed-in navbar. Callers do a full page load instead.

/** Sign out; returns where the browser should go next. */
export async function signOut(): Promise<string> {
  await endSession();
  return "/";
}

/** Called by IdleGuard when the idle limit runs out: home page with a notice. */
export async function signOutForInactivity(reason: SignedOutReason = "idle"): Promise<string> {
  await endSession();
  return `/?signed_out=${reason === "expired" ? "expired" : "idle"}`;
}
