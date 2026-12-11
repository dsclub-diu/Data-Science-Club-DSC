import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, BookOpen, CheckCircle2, Clock, IdCard, ShieldAlert, Trophy, Users, XCircle } from "lucide-react";
import { ApplicationForm } from "@/components/join/application-form";
import { SignInButton } from "@/components/sign-in-button";
import { Button } from "@/components/ui/button";
import { getSession } from "@/lib/auth";
import { dateToMonth } from "@/lib/membership";
import { getMyMember, getSiteSettings } from "@/lib/membership-server";
import { safeNextPath } from "@/lib/permissions";

export const metadata = {
  title: "Join Us",
  description: "Become a member of the Data Science Club, Daffodil International University.",
};

const PERKS = [
  { icon: BookOpen, title: "Workshops & resources", body: "Hands-on sessions from Python basics to deep learning." },
  { icon: Users, title: "Study & project groups", body: "Learn with peers and build real projects together." },
  { icon: Trophy, title: "Competitions", body: "Team up for Kaggle, datathons and hackathons." },
  { icon: IdCard, title: "Member ID card", body: "Your digital club ID with a QR code the committee can verify." },
];

export default async function JoinPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const { user, profile } = await getSession();
  // Old-style /join?next=... links (bookmarks, emails): signed-in people go straight back.
  if (user && next) redirect(safeNextPath(next));

  const [member, settings] = await Promise.all([user ? getMyMember(user.id) : null, getSiteSettings()]);

  return (
    // Phones: intro, then the apply panel, then perks. Desktop: intro + perks left, panel right.
    <main className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-12 lg:grid-cols-[1fr_1.35fr] lg:items-start lg:gap-x-10 lg:gap-y-8">
      <header className="lg:col-start-1 lg:row-start-1">
        <p className="font-heading text-sm font-medium tracking-widest text-brand-blue uppercase">Join DSC</p>
        <h1 className="mt-2 text-4xl font-bold md:text-5xl">Learn data science with people who love it</h1>
        <p className="mt-4 max-w-xl text-lg text-muted-foreground">
          Membership is open to all DIU students, from any department, at any level. The fee is ৳{settings.membership_fee}, paid by bKash.
        </p>
      </header>

      <section aria-labelledby="apply-heading" className="glass rounded-2xl p-6 md:p-8 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        {!user ? (
          <div className="py-6 text-center">
            <h2 id="apply-heading" className="text-2xl font-bold">Apply for membership</h2>
            <p className="mx-auto mt-2 max-w-sm text-muted-foreground">
              Sign in with Google to start your application. Already a member? Signing in takes you to your account.
            </p>
            <div className="mt-6 flex justify-center">
              <SignInButton next="/join" size="lg" label="Sign in" />
            </div>
          </div>
        ) : member?.status === "active" || member?.status === "alumni" ? (
          <Status icon={<CheckCircle2 className="size-8 text-brand-green-ink" aria-hidden />} title="You're a member">
            <p>
              Member code <span className="font-mono font-medium text-foreground">{member.member_code}</span>
              {member.status === "alumni" ? " (alumni)" : ""}. Welcome to the club!
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button asChild><Link href="/dashboard">Your dashboard <ArrowRight aria-hidden /></Link></Button>
              <Button asChild variant="outline"><Link href="/dashboard/id-card">ID card</Link></Button>
            </div>
          </Status>
        ) : member?.status === "pending" ? (
          <Status icon={<Clock className="size-8 text-brand-blue" aria-hidden />} title="Application received">
            <p>We&apos;ll verify your bKash payment (TrxID <span className="font-mono">{member.bkash_trxid}</span>) and review your application soon.</p>
            <Button asChild className="mt-5"><Link href="/dashboard">Track its status <ArrowRight aria-hidden /></Link></Button>
          </Status>
        ) : member?.status === "suspended" ? (
          <Status icon={<ShieldAlert className="size-8 text-destructive" aria-hidden />} title="Membership suspended">
            <p>Your membership is currently suspended. Please contact the executive committee.</p>
          </Status>
        ) : (
          <>
            <h2 id="apply-heading" className="text-2xl font-bold">{member ? "Apply again" : "Apply for membership"}</h2>
            {member?.status === "rejected" && (
              <div role="status" className="mt-4 flex gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm">
                <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
                <div>
                  <p className="font-medium">Your previous application wasn&apos;t approved.</p>
                  {member.rejection_reason && <p className="mt-1">Reason: {member.rejection_reason}</p>}
                  <p className="mt-1 text-muted-foreground">Fix the details below and submit again.</p>
                </div>
              </div>
            )}
            <p className="mt-2 mb-6 text-sm text-muted-foreground">Signed in as {user.email}. Takes about three minutes.</p>
            <ApplicationForm
              bkash={{ fee: settings.membership_fee, number: settings.bkash_number, accountName: settings.bkash_account_name }}
              initial={{
                full_name: profile?.full_name ?? "",
                student_id: member?.student_id ?? profile?.student_id ?? "",
                department: member?.department ?? profile?.department ?? "",
                batch: member?.batch ?? profile?.batch ?? "",
                expected_graduation: dateToMonth(member?.expected_graduation),
                phone: member?.phone ?? profile?.phone ?? "",
                university_email: member?.university_email ?? user.email ?? "", // prefilled with the Google email; editable
                github_linkedin: member?.github_linkedin ?? "",
                interests: (member?.interests ?? []) as ApplicationFormInterests,
                bkash_number: member?.bkash_number ?? "",
                bkash_trxid: member?.bkash_trxid ?? "",
                fee_amount: member?.fee_amount ?? settings.membership_fee,
                consent: false,
              }}
            />
          </>
        )}
      </section>

      <section aria-label="Why join" className="lg:col-start-1 lg:row-start-2">
        <ul className="grid gap-4 sm:grid-cols-2">
          {PERKS.map(({ icon: Icon, title, body }) => (
            <li key={title} className="glass rounded-2xl p-5">
              <Icon className="size-5 text-brand-blue" aria-hidden />
              <h2 className="mt-3 font-semibold">{title}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{body}</p>
            </li>
          ))}
        </ul>
        <ol className="mt-8 space-y-3 text-sm">
          {["Sign in with your Google account", "Send the fee by bKash and fill in the form", "The committee verifies the payment and approves you", "Get your digital ID card by email"].map((step, i) => (
            <li key={step} className="flex items-center gap-3">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand-green/15 font-heading text-sm font-bold text-brand-green-ink">{i + 1}</span>
              {step}
            </li>
          ))}
        </ol>
      </section>

    </main>
  );
}

type ApplicationFormInterests = React.ComponentProps<typeof ApplicationForm>["initial"]["interests"];

function Status({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div role="status" className="py-4">
      {icon}
      <h2 id="apply-heading" className="mt-3 text-2xl font-bold">{title}</h2>
      <div className="mt-2 text-muted-foreground">{children}</div>
    </div>
  );
}
