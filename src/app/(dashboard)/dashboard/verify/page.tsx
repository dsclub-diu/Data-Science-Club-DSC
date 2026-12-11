import { redirect } from "next/navigation";
import { QrCode } from "lucide-react";
import { VerifyForm } from "@/components/ec/verify-form";
import { requireRoute } from "@/lib/auth";

export const metadata = { title: "Verify" };

export default async function Page({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  await requireRoute("/dashboard/verify");
  const { code } = await searchParams;
  const clean = code?.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  if (clean) redirect(`/dashboard/verify/${clean}`);

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-10">
      <section className="glass rounded-2xl p-6 md:p-8">
        <QrCode className="size-8 text-brand-blue" aria-hidden />
        <h1 className="mt-3 text-3xl font-bold">Verify a member</h1>
        <p className="mt-2 mb-6 text-muted-foreground">
          Scan the QR on a member&apos;s ID card with your phone camera, or type the code printed under it.
        </p>
        <VerifyForm />
      </section>
    </main>
  );
}
