import { SideNav } from "@/components/side-nav";
import { sideNavFor, type Access } from "@/lib/permissions";
import { cn } from "@/lib/utils";

/** Layout for /dashboard/* and /admin/*: side navbar (md+; on phones it is in the navbar drawer) + page. Public pages never use it. `wide` (admin): up to 1600px for tables. */
export function DashboardShell({ access, children, wide = false }: { access: Access; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className={cn("mx-auto flex w-full flex-col md:flex-row md:gap-2 md:px-4", wide ? "max-w-[1600px]" : "max-w-7xl")}>
      <SideNav groups={sideNavFor(access)} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
