import { PageShell } from "@/components/page-shell";
import { requireRoute } from "@/lib/auth";

export const metadata = { title: "Audit Log" };

export default async function Page() {
  await requireRoute("/admin/audit");
  return <PageShell title="Audit Log" description="History of privileged actions." />;
}
