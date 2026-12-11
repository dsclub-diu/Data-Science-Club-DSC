import { CommitteeManager, type AdminTerm } from "@/components/admin/committee-manager";
import type { CommitteePerson } from "@/components/admin/committee-people";
import { requireRoute } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Committee" };

/** Academic-year label for today in Dhaka: July–June, e.g. "2026-27". */
function currentTermLabel() {
  const [y, m] = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date()).split("-").map(Number);
  const start = m >= 7 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

export default async function Page() {
  const { access } = await requireRoute("/admin/committee");
  const supabase = await createClient();
  const [{ data: terms, error }, { data: people, error: peopleError }, { data: positions }] = await Promise.all([
    supabase.rpc("committee_terms_admin"),
    supabase.rpc("committee_people_admin"),
    supabase.from("positions").select("id, name, tier, active").order("tier").order("sort_order"),
  ]);
  if (error || peopleError) throw new Error(`[admin/committee] load failed: ${(error ?? peopleError)!.message}`);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-8">
      <header className="glass rounded-2xl p-6">
        <h1 className="text-3xl font-bold">Committee</h1>
        <p className="mt-1 text-muted-foreground">
          Assign people to positions for a term. Use past dates to record earlier committees; people without an account can be added by name.
          {!access.isSuperAdmin && " You can't change your own terms or tier 1–2 positions."}
        </p>
      </header>
      <CommitteeManager
        terms={(terms ?? []) as AdminTerm[]}
        people={(people ?? []) as CommitteePerson[]}
        positions={(positions ?? []) as { id: string; name: string; tier: number; active: boolean }[]}
        isSuperAdmin={access.isSuperAdmin}
        defaultLabel={currentTermLabel()}
        today={today}
      />
    </main>
  );
}
