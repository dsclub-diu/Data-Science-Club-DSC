import { PageShell } from "@/components/page-shell";
import { requireRoute } from "@/lib/auth";

export const metadata = { title: "Verify" };

export default async function Page() {
  await requireRoute("/ec/verify");
  return <PageShell title="Verify" description="Verify member ID cards." />;
}
