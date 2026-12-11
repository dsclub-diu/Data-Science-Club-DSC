import { SectionNav } from "@/components/section-nav";
import { requireAccess } from "@/lib/auth";
import { requirementFor, visibleRoutes } from "@/lib/permissions";

/** Section gate: needs access to at least one page under /admin. Pages check their own rule too. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { access } = await requireAccess(requirementFor("/admin")!);
  return (
    <>
      <SectionNav title="Admin" routes={visibleRoutes(access, "admin")} />
      {children}
    </>
  );
}
