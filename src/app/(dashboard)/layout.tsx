import { DashboardShell } from "@/components/dashboard-shell";
import { requireDashboard } from "@/lib/auth";

/**
 * /dashboard/*: members (pending, active, alumni) and anyone holding a role.
 * Others are sent to /join. Each page also checks its own rule (DASHBOARD_ROUTES).
 */
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { access } = await requireDashboard();
  return <DashboardShell access={access}>{children}</DashboardShell>;
}
