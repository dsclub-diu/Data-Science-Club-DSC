import { redirect } from "next/navigation";
import { requireAccess } from "@/lib/auth";
import { requirementFor, visibleRoutes } from "@/lib/permissions";

/** /admin → the first page in the section this user can open. */
export default async function Page() {
  const { access } = await requireAccess(requirementFor("/admin")!);
  redirect(visibleRoutes(access, "admin")[0] ?? "/dashboard");
}
