import { CheckCircle2, GraduationCap, HelpCircle, ShieldX } from "lucide-react";
import { VerifyForm } from "@/components/ec/verify-form";
import { PersonAvatar } from "@/components/person-avatar";
import { requireRoute } from "@/lib/auth";
import { currentPositions, positionLabels } from "@/lib/card-positions";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { formatCalendarDate, formatMonthYear } from "@/lib/event-format";
import { cn } from "@/lib/utils";

export const metadata = { title: "Verify", robots: { index: false } };

type Verified = {
  full_name: string | null;
  photo_url: string | null;
  member_code: string;
  department: string;
  batch: string;
  status: "active" | "alumni" | "suspended";
  expected_graduation: string;
  position_name: string | null;
  member_since: string | null;
};

const BADGE = {
  active: { label: "Active", icon: CheckCircle2, cls: "border-brand-green/50 bg-brand-green/15 text-brand-green-ink" },
  alumni: { label: "Alumni", icon: GraduationCap, cls: "border-brand-blue/50 bg-brand-blue/15 text-brand-blue" },
  suspended: { label: "Suspended", icon: ShieldX, cls: "border-destructive/50 bg-destructive/15 text-destructive" },
  missing: { label: "Not found", icon: HelpCircle, cls: "border-border bg-muted text-muted-foreground" },
} as const;

export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  await requireRoute("/dashboard/verify");
  const { code } = await params;
  const clean = decodeURIComponent(code).replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 40);
  let m: Verified | null = null;
  if (/^[A-Z0-9]{16}$/.test(clean)) {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("verify_member", { p_code: clean });
    if (error) throw new Error(`[verify] lookup failed: ${error.message}`);
    m = ((data ?? []) as Verified[])[0] ?? null;
  }
  // Same positions as the ID card (current terms, Dhaka date); verify_member only returns the most senior one.
  const positions = m ? positionLabels(await positionsByCode(m.member_code), m.status) : [];
  const b = BADGE[m?.status ?? "missing"];
  const Icon = b.icon;

  return (
    <main className="mx-auto w-full max-w-2xl space-y-6 px-4 py-10">
      <section className="glass rounded-2xl p-6 text-center md:p-8" aria-live="polite">
        <div role="status" className={cn("mx-auto flex w-full max-w-sm items-center justify-center gap-3 rounded-2xl border-2 px-6 py-5", b.cls)}>
          <Icon className="size-10" aria-hidden />
          <span className="font-heading text-4xl font-bold tracking-tight">{b.label}</span>
        </div>
        {m ? (
          <div className="mt-8 flex flex-col items-center">
            <PersonAvatar name={m.full_name} src={m.photo_url} className="size-28 text-2xl" />
            <h1 className="mt-4 text-2xl font-bold">{m.full_name ?? "Unnamed member"}</h1>
            <p className="font-mono text-lg">{m.member_code}</p>
            <ul aria-label="Position" className="mt-2 flex flex-wrap justify-center gap-1.5">
              {positions.map((p) => <li key={p} className="rounded-full border border-brand-blue/40 bg-brand-blue/10 px-3 py-0.5 text-sm font-medium">{p}</li>)}
            </ul>
            <dl className="mt-6 grid w-full grid-cols-2 gap-4 text-left text-sm sm:grid-cols-4">
              <Item label="Department" value={m.department} />
              <Item label="Batch" value={m.batch} />
              <Item label="Valid until" value={formatMonthYear(m.expected_graduation)} />
              <Item label="Member since" value={m.member_since ? formatCalendarDate(m.member_since) : "—"} />
            </dl>
          </div>
        ) : (
          <p className="mt-6 text-muted-foreground">
            No member matches code <span className="font-mono break-all">{clean || "(empty)"}</span>. Pending, rejected or
            replaced cards don&apos;t verify.
          </p>
        )}
      </section>
      <section className="glass rounded-2xl p-6">
        <h2 className="mb-3 font-semibold">Check another card</h2>
        <VerifyForm />
      </section>
    </main>
  );
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border/60 p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}

/** Member id by code (secret key; the page already checked the verify permission), then their current positions. */
async function positionsByCode(code: string): Promise<string[]> {
  const { data } = await createAdminClient().from("members").select("id").eq("member_code", code).maybeSingle();
  return data?.id ? currentPositions(data.id as string) : [];
}
