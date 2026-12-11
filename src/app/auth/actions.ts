"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { LAST_ACTIVE_COOKIE, type SignedOutReason } from "@/lib/session-policy";

async function endSession() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  (await cookies()).delete(LAST_ACTIVE_COOKIE);
  revalidatePath("/", "layout");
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
