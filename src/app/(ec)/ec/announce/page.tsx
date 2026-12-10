import { PageShell } from "@/components/page-shell";
import { requireRoute } from "@/lib/auth";

export const metadata = { title: "Announcements" };

export default async function Page() {
  await requireRoute("/ec/announce");
  return <PageShell title="Announcements" description="Publish announcements to members." />;
}
