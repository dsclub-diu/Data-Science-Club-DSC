import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Download } from "lucide-react";
import { PersonAvatar } from "@/components/person-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requireRoute } from "@/lib/auth";
import { currentPositions } from "@/lib/card-positions";
import { formatCalendarDate, formatMonthYear } from "@/lib/event-format";
import { can } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/server";

export const metadata = { title: "Member" };
const UUID = /^[0-9a-f-]{36}$/i;

/** One member's full record (members.view). Read with the secret key after the permission check. */
export default async function MemberPage({ params }: { params: Promise<{ id: string }> }) {
  const { access } = await requireRoute("/admin/members");
  if (!can(access, "members.view")) redirect("/admin/members");
  const { id } = await params;
  if (!UUID.test(id)) notFound();

  const admin = createAdminClient();
  const [{ data: m }, { data: p }, positions] = await Promise.all([
    admin.from("members").select("member_code, student_id, department, batch, expected_graduation, status, phone, university_email, fee_amount, bkash_trxid, payment_verified_at, approved_at, created_at, suspension_reason, rejection_reason, card_generated_at, github_linkedin").eq("id", id).maybeSingle(),
    admin.from("profiles").select("full_name, email, avatar_url, member_since").eq("id", id).maybeSingle(),
    currentPositions(id).catch(() => [] as string[]),
  ]);
  if (!m) notFound();
  const hasCard = !!m.member_code && (m.status === "active" || m.status === "alumni");
  const d = (v: string | null) => (v ? formatCalendarDate(v.slice(0, 10)) : "—");
  const rows: [string, React.ReactNode][] = [
    ["Member code", <span key="c" className="font-mono">{m.member_code ?? "—"}</span>],
    ["Student ID", m.student_id],
    ["Department", m.department],
    ["Batch", m.batch],
    ["Graduates", formatMonthYear(m.expected_graduation)],
    ["Position", positions.length ? positions.join(", ") : m.status === "alumni" ? "Alumni" : "Member"],
    ["Account email", p?.email ?? "—"],
    ["Application email", m.university_email],
    ["Phone", m.phone ?? "—"],
    ["GitHub / LinkedIn", m.github_linkedin ?? "—"],
    ["Fee", m.fee_amount === null ? "Waived" : `৳${m.fee_amount}`],
    ["bKash TrxID", <span key="t" className="font-mono">{m.bkash_trxid ?? "—"}</span>],
    ["Payment verified", d(m.payment_verified_at)],
    ["Applied", d(m.created_at)],
    ["Approved", d(m.approved_at)],
    ["Member since", d(p?.member_since ?? null)],
  ];
  if (m.suspension_reason) rows.push(["Suspension reason", m.suspension_reason]);
  if (m.rejection_reason) rows.push(["Rejection reason", m.rejection_reason]);

  return (
    <main className="mx-auto w-full max-w-5xl space-y-6 px-4 py-8">
      <Link href="/admin/members" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden /> Members</Link>
      <header className="glass flex flex-wrap items-center gap-4 rounded-2xl p-6">
        <PersonAvatar name={p?.full_name} src={p?.avatar_url} className="size-16 text-xl" />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold">{p?.full_name ?? "Unnamed member"}</h1>
          <p className="text-muted-foreground">{p?.email}</p>
        </div>
        <Badge variant="outline" className="capitalize">{m.status}</Badge>
      </header>
      <div className="grid gap-6 lg:grid-cols-[1fr_1.1fr]">
        <section className="glass rounded-2xl p-6" aria-labelledby="details-h">
          <h2 id="details-h" className="mb-4 font-semibold">Details</h2>
          <dl className="grid gap-x-4 gap-y-3 text-sm sm:grid-cols-2">
            {rows.map(([k, v]) => <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-medium break-words">{v}</dd></div>)}
          </dl>
        </section>
        <section className="glass rounded-2xl p-6" aria-labelledby="card-h">
          <h2 id="card-h" className="mb-4 font-semibold">ID card</h2>
          {hasCard ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element -- private, generated PNG */}
              <img src={`/admin/members/${id}/card.png?v=${encodeURIComponent(m.card_generated_at ?? "")}`} alt={`ID card of ${p?.full_name ?? "member"}`} width={1012} height={638} className="h-auto w-full rounded-xl border border-border/60" />
              <Button asChild variant="outline" className="mt-4"><a href={`/admin/members/${id}/card.png?download`}><Download aria-hidden /> Download card</a></Button>
            </>
          ) : (
            <p className="text-muted-foreground">Only active and alumni members have an ID card.</p>
          )}
        </section>
      </div>
    </main>
  );
}
