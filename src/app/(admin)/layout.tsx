import { DashboardShell } from "@/components/dashboard-shell";
import { SessionHydrator } from "@/components/session-provider";
import { getSessionView } from "@/lib/session-view-server";
import { requireAccess } from "@/lib/auth";
import { requirementFor } from "@/lib/permissions";

/** Section gate: needs access to at least one page under /admin. Pages check their own rule too. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { access } = await requireAccess(requirementFor("/admin")!);
  const view = await getSessionView(); // same per-request lookup; hands the session to the client navbar
  return (
    <>
      <SessionHydrator value={view} />
      <DashboardShell access={access} wide>{children}</DashboardShell>
    </>
  );
}
