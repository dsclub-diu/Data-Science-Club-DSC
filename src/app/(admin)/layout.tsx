import { requireAccess } from "@/lib/auth";
import { requirementFor } from "@/lib/permissions";

/** Section gate: needs access to at least one page under /admin. Pages check their own rule too. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireAccess(requirementFor("/admin")!);
  return children;
}
