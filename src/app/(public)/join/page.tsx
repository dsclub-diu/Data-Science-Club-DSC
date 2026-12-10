import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, BookOpen, CheckCircle2, Clock, IdCard, Trophy, Users, XCircle } from "lucide-react";
import { ApplicationForm } from "@/components/join/application-form";
import { WithdrawButton } from "@/components/join/withdraw-button";
import { SignInButton } from "@/components/sign-in-button";
import { Button } from "@/components/ui/button";
import { getSession } from "@/lib/auth";
import { formatCalendarDate } from "@/lib/event-format";
import { INTERESTS } from "@/lib/membership";
import { getMyLatestApplication } from "@/lib/membership-server";
import { safeNextPath } from "@/lib/permissions";

export const metadata = {
  title: "Join",
  description: "Become a member of the Data Science Club, Daffodil International University.",
};

const PERKS = [
  { icon: BookOpen, title: "Workshops & resources", body: "Hands-on sessions from Python basics to deep learning." },
  { icon: Users, title: "Study & project groups", body: "Learn with peers and build real projects together." },
  { icon: Trophy, title: "Competitions", body: "Team up for Kaggle, datathons and hackathons." },
  { icon: IdCard, title: "Member ID card", body: "Your digital club ID, verified by the committee." },
];

const dhakaDate = (iso: string) =>
  formatCalendarDate(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date(iso)));

export default async function JoinPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const { user, profile } = await getSession();
  // Sign-in for a protected page (requireUser -> /join?next=...): go straight back.
  if (user && next) redirect(safeNextPath(next));

  const application = user && !profile?.member_since ? await getMyLatestApplication(user.id) : null;

  return (
    // Phones: intro, then the apply panel, then perks. Desktop: intro + perks left, panel right.
    <main className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-12 lg:grid-cols-[1fr_1.15fr] lg:items-start lg:gap-x-10 lg:gap-y-8">
      <header className="lg:col-start-1 lg:row-start-1">
        <p className="font-heading text-sm font-medium tracking-widest text-brand-blue uppercase">Join DSC</p>
        <h1 className="mt-2 text-4xl font-bold md:text-5xl">Learn data science with people who love it</h1>
        <p className="mt-4 max-w-xl text-lg text-muted-foreground">
          Membership is open to all DIU students, from any department, at any level.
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
              <SignInButton next="/join" size="lg" label="Sign in with Google" />
            </div>
          </div>
        ) : profile?.member_since ? (
          <Status icon={<CheckCircle2 className="size-8 text-brand-green-ink" aria-hidden />} title="You're a member">
            <p>Member since {formatCalendarDate(profile.member_since)}. Welcome to the club!</p>
            <Button asChild className="mt-5">
              <Link href="/dashboard">Go to your dashboard <ArrowRight aria-hidden /></Link>
            </Button>
          </Status>
        ) : application?.status === "pending" ? (
          <Status icon={<Clock className="size-8 text-brand-blue" aria-hidden />} title="Application received">
            <p>
              You applied on {dhakaDate(application.created_at)}. The executive committee will review it soon; check back here
              for the decision.
            </p>
            {application.interests.length > 0 && (
              <p className="mt-3 text-sm">
                Interests:{" "}
                {application.interests.map((v) => INTERESTS.find((i) => i.value === v)?.label ?? v).join(", ")}
              </p>
            )}
            <div className="mt-5"><WithdrawButton /></div>
          </Status>
        ) : (
          <>
            <h2 id="apply-heading" className="text-2xl font-bold">Apply for membership</h2>
            {application?.status === "rejected" && (
              <div role="status" className="mt-4 flex gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm">
                <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
                <div>
                  <p className="font-medium">Your previous application wasn&apos;t approved.</p>
                  {application.review_note && <p className="mt-1">Note from the committee: {application.review_note}</p>}
                  <p className="mt-1 text-muted-foreground">You&apos;re welcome to apply again.</p>
                </div>
              </div>
            )}
            {application?.status === "withdrawn" && (
              <p role="status" className="mt-4 text-sm text-muted-foreground">You withdrew your previous application. You can apply again below.</p>
            )}
            <p className="mt-2 mb-6 text-sm text-muted-foreground">Signed in as {user.email}. Takes about two minutes.</p>
            <ApplicationForm
              initial={{
                full_name: profile?.full_name ?? "",
                student_id: profile?.student_id ?? "",
                department: profile?.department ?? "",
                batch: profile?.batch ?? "",
                phone: profile?.phone ?? "",
                motivation: application?.motivation ?? "",
                interests: application?.interests ?? [],
                accepted_rules: false,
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
          {["Sign in with your Google account", "Fill in a short application", "The executive committee reviews it"].map((step, i) => (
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

function Status({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div role="status" className="py-4">
      {icon}
      <h2 id="apply-heading" className="mt-3 text-2xl font-bold">{title}</h2>
      <div className="mt-2 text-muted-foreground">{children}</div>
    </div>
  );
}
