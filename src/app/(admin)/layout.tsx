import { DashboardShell } from "@/components/dashboard-shell";
import { requireAccess } from "@/lib/auth";
import { requirementFor } from "@/lib/permissions";

/** Section gate: needs access to at least one page under /admin. Pages check their own rule too. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { access } = await requireAccess(requirementFor("/admin")!);
  return <DashboardShell access={access}>{children}</DashboardShell>;
}
