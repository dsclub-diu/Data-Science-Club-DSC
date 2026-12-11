import { DashboardShell } from "@/components/dashboard-shell";
import { requireDashboard } from "@/lib/auth";

/**
 * /dashboard/*: members (pending, active, alumni) and anyone holding a role.
 * Others go home (/?denied=1, or /?signin=1&next=… when signed out); never auto-sent to /join. Each page also checks its own rule (DASHBOARD_ROUTES).
 */
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { access } = await requireDashboard();
  return <DashboardShell access={access}>{children}</DashboardShell>;
}
