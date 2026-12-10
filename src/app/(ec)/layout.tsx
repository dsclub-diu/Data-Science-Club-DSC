import { requireRole } from "@/lib/auth";

export default async function EcLayout({ children }: { children: React.ReactNode }) {
  await requireRole("ec");
  return children;
}
