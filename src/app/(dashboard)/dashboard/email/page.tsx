import { EmailComposer } from "@/components/ec/email-composer";
import type { Segment } from "@/components/ec/audience-picker";
import { requireRoute } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Email members" };

export default async function Page() {
  const { access } = await requireRoute("/dashboard/email");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("member_segments");
  if (error) throw new Error(`[ec/email] segments failed: ${error.message}`);
  const canAll = can(access, "messages.send_all");

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-10">
      <header className="glass rounded-2xl p-6 md:p-8">
        <h1 className="text-3xl font-bold">Email members</h1>
        <p className="mt-2 text-muted-foreground">
          {canAll ? "Write to every active member or a department/batch." : "Write to a department or batch."}{" "}
          Messages go through the queue, which sends up to the daily limit and carries on the next day.
        </p>
      </header>
      <EmailComposer canAll={canAll} segments={((data ?? []) as Segment[]).map((s) => ({ ...s, n: Number(s.n) }))} />
    </main>
  );
}
