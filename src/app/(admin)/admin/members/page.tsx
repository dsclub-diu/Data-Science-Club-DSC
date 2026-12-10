import { PageShell } from "@/components/page-shell";
import { requireRoute } from "@/lib/auth";

export const metadata = { title: "Members" };

export default async function Page() {
  await requireRoute("/admin/members");
  return <PageShell title="Members" description="Manage all members and roles." />;
}
