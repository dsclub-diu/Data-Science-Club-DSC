import { redirect } from "next/navigation";
import { requireAccess } from "@/lib/auth";
import { requirementFor, visibleRoutes } from "@/lib/permissions";

/** /ec → the first page in the section this user can open. */
export default async function Page() {
  const { access } = await requireAccess(requirementFor("/ec")!);
  redirect(visibleRoutes(access, "ec")[0] ?? "/dashboard");
}
