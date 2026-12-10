import { PageShell } from "@/components/page-shell";
import { requireRoute } from "@/lib/auth";

export const metadata = { title: "Positions" };

export default async function Page() {
  await requireRoute("/admin/positions");
  return <PageShell title="Positions" description="Define committee positions." />;
}
