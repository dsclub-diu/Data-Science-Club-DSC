import { PageShell } from "@/components/page-shell";
import { requireRoute } from "@/lib/auth";

export const metadata = { title: "Content" };

export default async function Page() {
  await requireRoute("/admin/content");
  return <PageShell title="Content" description="Manage events, gallery and public pages." />;
}
