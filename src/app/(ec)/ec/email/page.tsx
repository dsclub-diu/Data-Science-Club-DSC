import { PageShell } from "@/components/page-shell";
import { requireRoute } from "@/lib/auth";

export const metadata = { title: "Email" };

export default async function Page() {
  await requireRoute("/ec/email");
  return <PageShell title="Email" description="Send emails to members." />;
}
