import Link from "next/link";
import { CommitteeManager, type AdminTerm } from "@/components/admin/committee-manager";
import type { CommitteePerson } from "@/components/admin/committee-people";
import { DismissCommittee } from "@/components/admin/dismiss-committee";
import { RestoreCommittee } from "@/components/admin/restore-committee";
import { Button } from "@/components/ui/button";
import { requireRoute } from "@/lib/auth";
import { formatCalendarDate } from "@/lib/event-format";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Committee" };
// Dismissing and restoring copy photos and redraw everyone's ID card.
export const maxDuration = 300;

/** One row of dismissed_committees_admin() (032). */
export type DismissedCommittee = {
  id: string; name: string; start_date: string; end_date: string; dismissed_at: string; people: number;
  can_restore: boolean; has_email: boolean; emails_total: number; emails_sent: number; emails_failed: number;
};

/** Academic-year label for today in Dhaka: July–June, e.g. "2026-27". */
function currentTermLabel() {
  const [y, m] = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date()).split("-").map(Number);
  const start = m >= 7 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

export default async function Page() {
  const { user, profile, access } = await requireRoute("/admin/committee");
  const supabase = await createClient();
  const [{ data: terms, error }, { data: people, error: peopleError }, { data: positions }] = await Promise.all([
    supabase.rpc("committee_terms_admin"),
    supabase.rpc("committee_people_admin"),
    supabase.from("positions").select("id, name, tier, active").order("tier").order("sort_order"),
  ]);
  if (error || peopleError) throw new Error(`[admin/committee] load failed: ${(error ?? peopleError)!.message}`);
  // Super admins: dismissing the committee and past dismissals (032).
  const [dismissed, supers, grants] = access.isSuperAdmin
    ? await Promise.all([supabase.rpc("dismissed_committees_admin"), supabase.rpc("super_admin_list"), supabase.rpc("person_permission_list")])
    : [null, null, null];
  const superError = dismissed?.error ?? supers?.error ?? grants?.error;
  if (superError) throw new Error(`[admin/committee] load failed: ${superError.message}`);
  const past = (dismissed?.data ?? []) as DismissedCommittee[];
  const current = ((terms ?? []) as AdminTerm[]).filter((t) => t.is_current && t.position_active).sort((a, b) => a.tier - b.tier);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());

  return (
    <main className="mx-auto w-full space-y-6 px-4 py-8">
      <header className="glass flex flex-wrap items-end justify-between gap-4 rounded-2xl p-6">
        <div className="min-w-0 flex-1 basis-80">
        <h1 className="text-3xl font-bold">Committee</h1>
        <p className="mt-1 text-muted-foreground">
          Assign people to positions for a term. Use past dates to record earlier committees; people without an account can be added by name.
          {!access.isSuperAdmin && " You can't change your own terms or tier 1–2 positions."}
        </p>
        </div>
        {access.isSuperAdmin && current.length > 0 && (
          <DismissCommittee terms={current} me={{ id: user.id, name: profile?.full_name ?? null }} today={today}
            superAdminIds={((supers?.data ?? []) as { id: string }[]).map((p) => p.id)}
            personGrantIds={((grants?.data ?? []) as { profile_id: string }[]).map((g) => g.profile_id)} />
        )}
      </header>
      {past.length > 0 && (
        <section className="glass rounded-2xl p-4 sm:p-6" aria-labelledby="dismissed-h">
          <h2 id="dismissed-h" className="mb-3 text-lg font-semibold">Dismissed committees</h2>
          <ul className="divide-y divide-border/60 rounded-xl border border-border/60">
            {past.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
                <div className="min-w-0 flex-1 basis-60">
                  <p className="font-medium break-words">{c.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatCalendarDate(c.start_date)} → {formatCalendarDate(c.end_date)} · {c.people} {c.people === 1 ? "person" : "people"} · Thank-you email:{" "}
                    {c.emails_total ? `${c.emails_sent} of ${c.emails_total} sent${c.emails_failed ? `, ${c.emails_failed} failed` : ""}` : c.has_email ? "uploaded, not sent" : "not written yet"}
                  </p>
                </div>
                <Button asChild size="sm" variant="outline"><Link href={`/admin/committee/past/${c.id}`}>Open and thank-you email</Link></Button>
                {c.can_restore && <RestoreCommittee id={c.id} name={c.name} emailsSent={c.emails_sent} />}
              </li>
            ))}
          </ul>
        </section>
      )}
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
