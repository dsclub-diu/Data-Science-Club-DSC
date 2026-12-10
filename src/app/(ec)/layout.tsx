import { requireAccess } from "@/lib/auth";
import { requirementFor } from "@/lib/permissions";

/** Section gate: needs access to at least one page under /ec. Pages check their own rule too. */
export default async function EcLayout({ children }: { children: React.ReactNode }) {
  await requireAccess(requirementFor("/ec")!);
  return children;
}
