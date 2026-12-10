import { PageShell } from "@/components/page-shell";
import { requireRoute } from "@/lib/auth";

export const metadata = { title: "Settings" };

export default async function Page() {
  await requireRoute("/admin/settings");
  return <PageShell title="Settings" description="Club-wide configuration." />;
}
