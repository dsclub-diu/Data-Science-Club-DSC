import { Inbox } from "lucide-react";
import { ApprovalList, type PendingApplication } from "@/components/ec/approval-list";
import { ApprovalsSeen } from "@/components/ec/approvals-seen";
import { requireRoute } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Approvals" };

export default async function Page() {
  await requireRoute("/dashboard/approvals");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("review_queue");
  if (error) throw new Error(`[approvals] load failed: ${error.message}`);
  const rows = (data ?? []) as PendingApplication[];
  const flagged = rows.filter((r) => r.duplicate_trxid || r.short_payment).length;

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-10">
      <ApprovalsSeen />
      <header className="glass rounded-2xl p-6 md:p-8">
        <h1 className="text-3xl font-bold">Approvals</h1>
        <p className="mt-2 text-muted-foreground">
          Check each TrxID against the club&apos;s bKash statement, mark the payment verified, then approve.
        </p>
        <p className="mt-3 text-sm">
          <span className="font-semibold">{rows.length}</span> pending
          {flagged > 0 && <> · <span className="font-semibold text-destructive">{flagged} flagged</span></>}
        </p>
      </header>
      {rows.length === 0 ? (
        <section className="glass grid place-items-center rounded-2xl p-12 text-center">
          <Inbox className="size-10 text-muted-foreground" aria-hidden />
          <h2 className="mt-3 text-lg font-semibold">All caught up</h2>
          <p className="text-sm text-muted-foreground">No applications are waiting for review.</p>
        </section>
      ) : (
        <ApprovalList rows={rows} />
      )}
    </main>
  );
}
