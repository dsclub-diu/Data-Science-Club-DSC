import Link from "next/link";
import { IdCard, RotateCcw, ShieldAlert, XCircle } from "lucide-react";
import { StatusTimeline } from "@/components/member/status-timeline";
import { Button } from "@/components/ui/button";
import { requireDashboard } from "@/lib/auth";
import { formatMonthYear } from "@/lib/event-format";
import { getMyMember } from "@/lib/membership-server";

export const metadata = { title: "Dashboard" };

export default async function Page({ searchParams }: { searchParams: Promise<{ denied?: string }> }) {
  const [{ user, profile }, { denied }] = await Promise.all([requireDashboard(), searchParams]);
  const member = await getMyMember(user.id);
  const first = profile?.full_name?.split(" ")[0];

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-10">
      <section className="glass rounded-2xl p-6 md:p-8">
        <h1 className="text-3xl font-bold">Welcome{first ? `, ${first}` : ""}</h1>
        <p className="mt-2 text-muted-foreground">{member?.status === "pending" ? "Your application status." : "Your club overview."}</p>
        {denied && (
          <p role="alert" className="mt-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm">
            You don&apos;t have permission to open that page.
          </p>
        )}
      </section>

      <section aria-labelledby="membership-heading" className="glass rounded-2xl p-6 md:p-8">
        <h2 id="membership-heading" className="text-xl font-bold">Membership</h2>
        {!member ? (
          <p className="mt-3 text-muted-foreground">
            You don&apos;t have a membership record. Your committee role gives you the tools in the menu.
          </p>
        ) : member.status === "rejected" ? (
          <div role="status" className="mt-4 flex gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-4">
            <XCircle className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden />
            <div>
              <p className="font-medium">Your application wasn&apos;t approved.</p>
              {member.rejection_reason && <p className="mt-1 text-sm">Reason: {member.rejection_reason}</p>}
              <Button asChild size="sm" className="mt-3"><Link href="/join"><RotateCcw aria-hidden /> Apply again</Link></Button>
            </div>
          </div>
        ) : member.status === "suspended" ? (
          <div role="status" className="mt-4 flex gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-4">
            <ShieldAlert className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden />
            <div>
              <p className="font-medium">Your membership is suspended.</p>
              {member.suspension_reason && <p className="mt-1 text-sm">Reason: {member.suspension_reason}</p>}
              <p className="mt-1 text-sm text-muted-foreground">Contact the executive committee if you have questions.</p>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-6">
            {/* Imported members never applied or paid, so there are no steps to show. */}
            {member.bkash_trxid && <StatusTimeline submittedAt={member.created_at} verifiedAt={member.payment_verified_at} approvedAt={member.approved_at} />}
            {member.status === "pending" ? (
              <p className="text-sm text-muted-foreground">
                The committee checks TrxID <span className="font-mono">{member.bkash_trxid}</span> (৳{member.fee_amount}) against
                the club&apos;s bKash statement, then approves your application. You&apos;ll get an email with your ID card.
              </p>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border/60 p-4">
                <div>
                  <p className="font-mono text-lg font-semibold">{member.member_code}</p>
                  <p className="text-sm text-muted-foreground">
                    {member.status === "alumni" ? "Alumni" : "Active member"} · {member.department}, batch {member.batch}
                    {member.expected_graduation && <> · graduating {formatMonthYear(member.expected_graduation)}</>}
                  </p>
                </div>
                <Button asChild><Link href="/dashboard/id-card"><IdCard aria-hidden /> View ID card</Link></Button>
              </div>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
