import { PageShell } from "@/components/page-shell";
import { requireRoute } from "@/lib/auth";

export const metadata = { title: "Approvals" };

export default async function Page() {
  await requireRoute("/ec/approvals");
  return <PageShell title="Approvals" description="Review pending membership requests." />;
}
