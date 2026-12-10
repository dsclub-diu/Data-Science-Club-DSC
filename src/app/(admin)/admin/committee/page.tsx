import { PageShell } from "@/components/page-shell";
import { requireRoute } from "@/lib/auth";

export const metadata = { title: "Committee" };

export default async function Page() {
  await requireRoute("/admin/committee");
  return <PageShell title="Committee" description="Assign members to committee positions." />;
}
