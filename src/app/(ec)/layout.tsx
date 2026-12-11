import { SectionNav } from "@/components/section-nav";
import { requireAccess } from "@/lib/auth";
import { requirementFor, visibleRoutes } from "@/lib/permissions";

/** Section gate: needs access to at least one page under /ec. Pages check their own rule too. */
export default async function EcLayout({ children }: { children: React.ReactNode }) {
  const { access } = await requireAccess(requirementFor("/ec")!);
  return (
    <>
      <SectionNav title="EC" routes={visibleRoutes(access, "ec")} />
      {children}
    </>
  );
}
