import "server-only";
import { getSession } from "@/lib/auth";
import { getSiteSettings } from "@/lib/membership-server";
import { buildSessionView, SIGNED_OUT, type SessionView } from "@/lib/session-view";

/** The SessionView for this request (reuses the per-request getSession cache). */
export async function getSessionView(): Promise<SessionView> {
  const { user, profile, access } = await getSession();
  if (!user) return SIGNED_OUT;
  const settings = await getSiteSettings();
  return buildSessionView(user, profile, access, settings.idle_timeout_minutes);
}
