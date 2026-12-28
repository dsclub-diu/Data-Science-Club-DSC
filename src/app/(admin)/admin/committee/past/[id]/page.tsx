import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { RestoreCommittee } from "@/components/admin/restore-committee";
import { ThankYouEmail, type ThankYouRow } from "@/components/admin/thank-you-email";
import { Button } from "@/components/ui/button";
import { requireAccess } from "@/lib/auth";
import { quotaToday } from "@/lib/email-queue";
import { formatCalendarDate, formatInstant } from "@/lib/event-format";
import { createClient } from "@/lib/supabase/server";
import { canReceive, loadThankYou, type ThankYouPerson } from "@/lib/thank-you";
import { unknownPlaceholders, usesPlaceholder } from "@/lib/thank-you-template";
import type { DismissedCommittee } from "../../page";

export const metadata = { title: "Past committee" };
// Restoring redraws everyone's ID card.
export const maxDuration = 300;

function stateOf(p: ThankYouPerson): ThankYouRow["state"] {
  if (!p.was_queued || !p.status) return "none";
  if (p.status === "failed") return p.outcome_unknown ? "unknown" : "failed";
  return p.status === "pending" ? "queued" : p.status;
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireAccess({ superAdmin: true });
  const { id } = await params;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("dismissed_committees_admin");
  if (error) throw new Error(`[past committee] load failed: ${error.message}`);
  const committee = ((data ?? []) as DismissedCommittee[]).find((c) => c.id === id);
  if (!committee) notFound();
  const [thanks, quota] = await Promise.all([loadThankYou(id), quotaToday()]);
  if (!thanks) notFound();

  const { email, people } = thanks;
  const parts = [email.subject, email.html ?? ""];
  const unknown = unknownPlaceholders(...parts);
  const noCode = people.filter((p) => !p.member_code);
  const warnings = [
    ...email.warnings,
    ...(unknown.length ? [`Unknown placeholders will appear exactly as typed: ${unknown.join(", ")}.`] : []),
    ...(usesPlaceholder("member_code", ...parts) && noCode.length ? [`${noCode.map((p) => p.full_name ?? "Unnamed").join(", ")} ${noCode.length === 1 ? "has" : "have"} no member code, so {{member_code}} will be blank.`] : []),
  ];
  const rows: ThankYouRow[] = people.map((p) => ({
    key: p.person_key, name: p.full_name ?? "Unnamed", position: p.position_name, email: p.email, optedOut: p.opted_out,
    canReceive: canReceive(p), state: stateOf(p), error: p.last_error, sentAt: p.sent_at ? formatInstant(p.sent_at) : null,
  }));

  return (
    <main className="mx-auto w-full space-y-6 px-4 py-8">
      <header className="glass space-y-4 rounded-2xl p-6">
        <Link href="/admin/committee" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-brand-blue"><ArrowLeft className="size-4" aria-hidden /> Committee</Link>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-3xl font-bold break-words">{committee.name}</h1>
            <p className="mt-1 text-muted-foreground">
              {formatCalendarDate(committee.start_date)} → {formatCalendarDate(committee.end_date)} · {committee.people} {committee.people === 1 ? "person" : "people"} · dismissed {formatInstant(committee.dismissed_at)}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline"><a href={`/committee?term=${encodeURIComponent(committee.name)}`} target="_blank" rel="noopener"><ExternalLink aria-hidden /> Public page</a></Button>
            {committee.can_restore && <RestoreCommittee id={committee.id} name={committee.name} emailsSent={committee.emails_sent} />}
          </div>
        </div>
      </header>
      <ThankYouEmail committeeId={id} subject={email.subject} fileName={email.file_name} hasHtml={!!email.html} bytes={Buffer.byteLength(email.html ?? "", "utf8")}
        version={email.version} previewed={email.previewed_version === email.version} locked={!!email.sending_started_at} warnings={warnings} rows={rows}
        myEmail={user.email ?? null} from={process.env.MAIL_FROM ?? "the club address"} quota={{ remaining: quota.remaining, limit: quota.limit }} />
    </main>
  );
}
