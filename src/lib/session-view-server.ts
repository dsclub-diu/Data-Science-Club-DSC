import "server-only";
import { getSession } from "@/lib/auth";
import { getSiteSettings } from "@/lib/membership-server";
import { can, type Access } from "@/lib/permissions";
import { buildSessionView, SIGNED_OUT, type SessionView } from "@/lib/session-view";
import { createClient } from "@/lib/supabase/server";

/** The SessionView for this request (reuses the per-request getSession cache). */
export async function getSessionView(): Promise<SessionView> {
  const { user, profile, access } = await getSession();
  if (!user) return SIGNED_OUT;
  const [settings, approvals] = await Promise.all([getSiteSettings(), approvalsBadge(access)]);
  return buildSessionView(user, profile, access, settings.idle_timeout_minutes, approvals);
}

/** The Approvals badge count, only for members.approve holders (the function re-checks). Never throws. */
async function approvalsBadge(access: Access): Promise<number | null> {
  if (!can(access, "members.approve")) return null;
  const { data, error } = await (await createClient()).rpc("approvals_badge");
  if (error) { console.error("[session] approvals badge failed:", error.message); return null; }
  return typeof data === "number" ? data : null;
}
