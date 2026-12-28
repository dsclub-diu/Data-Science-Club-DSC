import type { Metadata } from "next";
import { BadgeCheck, CloudOff, GraduationCap, Mail, Phone, ShieldX } from "lucide-react";
import { PersonAvatar } from "@/components/person-avatar";
import { formatMonthYear } from "@/lib/event-format";
import { cn } from "@/lib/utils";
import { verifyCode, type VerifiedMember } from "@/lib/verify";

export const metadata: Metadata = {
  title: "Verify ID card",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
};
// Static per code, no session: rendered on first scan, then cached (ISR) for a minute (short, so a
// "try again" page after a failed lookup doesn't linger); membership, profile and committee changes
// purge it at once (revalidatePublic "verify" / "committee"). Codes are never prebuilt.
export const revalidate = 60;
export const dynamicParams = true;
export async function generateStaticParams() {
  return [];
}

const STATUS = {
  active: { label: "Active", cls: "border-brand-green/50 bg-brand-green/15 text-brand-green-ink" },
  alumni: { label: "Alumni", cls: "border-brand-blue/50 bg-brand-blue/15 text-brand-blue" },
  suspended: { label: "Suspended", cls: "border-destructive/50 bg-destructive/15 text-destructive" },
} as const;

/** Public page the ID card's QR opens. No login; public fields only. */
export default async function VerifyPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const res = await verifyCode(code); // never throws
  const m = res.result === "ok" ? res.member : null;
  const valid = !!m && m.status !== "suspended";

  if (res.result === "error") {
    return (
      <main className="mx-auto w-full max-w-xl px-4 py-10 md:py-14">
        <section role="status" data-testid="verify-banner" data-valid="error" className="glass rounded-2xl p-8 text-center">
          <CloudOff className="mx-auto size-10 text-muted-foreground" aria-hidden />
          <h1 className="mt-3 text-2xl font-bold">We couldn&apos;t check this card right now</h1>
          <p className="mt-2 text-muted-foreground">Please try again in a minute. If it keeps happening, contact the club.</p>
        </section>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-xl px-4 py-10 md:py-14">
      <section
        role="status"
        data-testid="verify-banner"
        data-valid={valid ? "yes" : "no"}
        className={cn(
          "flex items-center gap-4 rounded-2xl border-2 px-5 py-4",
          valid ? "border-brand-green/60 bg-brand-green/15 text-brand-green-ink" : "border-destructive/60 bg-destructive/10 text-destructive",
        )}
      >
        {valid ? <BadgeCheck className="size-10 shrink-0" aria-hidden /> : <ShieldX className="size-10 shrink-0" aria-hidden />}
        <div>
          <h1 className="font-heading text-2xl font-bold md:text-3xl">{valid ? "Verified member" : "Not valid"}</h1>
          <p className="text-sm text-foreground/80">
            {valid
              ? m!.status === "alumni" ? "A former member (alumni) of the Data Science Club, DIU." : "A current member of the Data Science Club, DIU."
              : m ? "This membership is suspended, so the card is not valid right now." : "This card isn't valid: the code is unknown or has been replaced."}
          </p>
        </div>
      </section>
      {m && <CardView m={m} />}
    </main>
  );
}

function CardView({ m }: { m: VerifiedMember }) {
  const s = STATUS[m.status];
  return (
    <article data-testid="verify-card" aria-label="ID card" className="relative mt-6 overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-[#0b3b3f] via-[#0c2a33] to-[#07131c] p-6 text-white shadow-xl md:p-8">
      <div aria-hidden className="pointer-events-none absolute -top-24 -right-24 size-64 rounded-full bg-brand-green/20 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-28 -left-20 size-64 rounded-full bg-brand-blue/25 blur-3xl" />
      <header className="relative flex items-center justify-between gap-3">
        <p className="font-heading text-xs font-semibold tracking-[0.2em] text-white/70 uppercase">Data Science Club · DIU</p>
        <span data-testid="verify-status" className={cn("rounded-full border px-3 py-0.5 text-xs font-semibold", s.cls, "bg-white/90 dark:bg-white/90")}>{s.label}</span>
      </header>
      <div className="relative mt-6 flex flex-col items-center gap-5 text-center sm:flex-row sm:items-center sm:text-left">
        <PersonAvatar name={m.full_name} src={m.photo_url} className="size-28 shrink-0 text-2xl ring-4 ring-white/20" />
        <div className="min-w-0">
          <h2 className="text-2xl font-bold text-white">{m.full_name ?? "Member"}</h2>
          <p data-testid="verify-code" className="mt-1 font-mono text-lg tracking-wide text-white/90">{m.member_code}</p>
          {m.positions.length > 0 && (
            <ul aria-label="Position" className="mt-2 flex flex-wrap justify-center gap-1.5 sm:justify-start">
              {m.positions.map((p) => <li key={p} className="rounded-full bg-white/15 px-3 py-0.5 text-sm font-medium">{p}</li>)}
            </ul>
          )}
        </div>
      </div>
      <dl className="relative mt-6 grid grid-cols-2 gap-3 text-sm">
        <Item label="Department" value={m.department} />
        <Item label="Batch" value={m.batch} />
        {m.expected_graduation && <Item label="Valid until" value={formatMonthYear(m.expected_graduation)} icon={GraduationCap} />}
        <Item label="Status" value={s.label} />
      </dl>
      {(m.email || m.phone) && (
        <ul className="relative mt-4 space-y-1 text-sm text-white/85">
          {m.email && <li className="flex items-center gap-2"><Mail className="size-4" aria-hidden /> {m.email}</li>}
          {m.phone && <li className="flex items-center gap-2"><Phone className="size-4" aria-hidden /> {m.phone}</li>}
        </ul>
      )}
    </article>
  );
}

function Item({ label, value, icon: Icon }: { label: string; value: string; icon?: React.ElementType }) {
  return (
    <div className="rounded-xl bg-white/10 p-3">
      <dt className="text-xs text-white/60">{label}</dt>
      <dd className="flex items-center gap-1.5 font-medium">{Icon && <Icon className="size-3.5" aria-hidden />}{value}</dd>
    </div>
  );
}
