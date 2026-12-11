import { DashboardShell } from "@/components/dashboard-shell";
import { SessionHydrator } from "@/components/session-provider";
import { getSessionView } from "@/lib/session-view-server";
import { requireDashboard } from "@/lib/auth";

/**
 * /dashboard/*: members (pending, active, alumni) and anyone holding a role.
 * Others go home (/?denied=1, or /?signin=1&next=… when signed out); never auto-sent to /join. Each page also checks its own rule (DASHBOARD_ROUTES).
 */
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { access } = await requireDashboard();
  const view = await getSessionView(); // same per-request lookup; hands the session to the client navbar
  return (
    <>
      <SessionHydrator value={view} />
      <DashboardShell access={access}>{children}</DashboardShell>
    </>
  );
}
