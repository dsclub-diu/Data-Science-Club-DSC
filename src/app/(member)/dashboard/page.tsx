import { PageShell } from "@/components/page-shell";
import { requireUser } from "@/lib/auth";

export const metadata = { title: "Dashboard" };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ denied?: string }>;
}) {
  const [{ profile }, { denied }] = await Promise.all([requireUser(), searchParams]);
  return (
    <PageShell
      title={`Welcome${profile?.full_name ? `, ${profile.full_name.split(" ")[0]}` : ""}`}
      description="Your club overview."
    >
      {denied && (
        <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm">
          You don&apos;t have permission to open that page.
        </p>
      )}
    </PageShell>
  );
}
