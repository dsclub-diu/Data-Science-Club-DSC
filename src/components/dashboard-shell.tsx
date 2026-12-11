import { SideNav } from "@/components/side-nav";
import { sideNavFor, type Access } from "@/lib/permissions";

/** Layout for /dashboard/* and /admin/*: side navbar (md+; on phones it is in the navbar drawer) + page. Public pages never use it. */
export function DashboardShell({ access, children }: { access: Access; children: React.ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col md:flex-row md:gap-2 md:px-4">
      <SideNav groups={sideNavFor(access)} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
