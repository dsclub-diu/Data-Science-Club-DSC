import { Suspense } from "react";
import { Download, IdCard } from "lucide-react";
import { EmailCardButton } from "@/components/member/email-card-button";
import { Button } from "@/components/ui/button";
import { requireRoute } from "@/lib/auth";
import { currentPositions, positionLabels } from "@/lib/card-positions";
import { cardImageUrl } from "@/lib/id-card-server";
import { getMyMember } from "@/lib/membership-server";
import { CardSkeleton } from "./card-skeleton";

export const metadata = { title: "ID Card" };

export default async function Page() {
  const { user } = await requireRoute("/dashboard/id-card");
  const member = await getMyMember(user.id);
  const hasCard = member && member.member_code && (member.status === "active" || member.status === "alumni");

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-10">
      <section className="glass rounded-2xl p-6 md:p-8">
        <h1 className="text-3xl font-bold">ID card</h1>
        {hasCard ? (
          <>
            <p className="mt-2 text-muted-foreground">
              Show the QR code at club events. The committee scans it to confirm you&apos;re a member. It updates automatically
              when your photo, position or status changes.
            </p>
            <ul aria-label="Position on your card" data-testid="card-positions" className="mt-4 flex flex-wrap gap-1.5">
              {positionLabels(await currentPositions(user.id), member.status).map((p) => (
                <li key={p} className="rounded-full border border-brand-blue/40 bg-brand-blue/10 px-3 py-0.5 text-sm font-medium">{p}</li>
              ))}
            </ul>
            {/* The card streams in: the page shows a card-shaped skeleton while it's checked (and redrawn if needed). */}
            <Suspense fallback={<CardSkeleton />}>
              <Card memberId={user.id} code={member.member_code!} />
            </Suspense>
            <div className="mt-6 flex flex-wrap gap-2">
              <Button asChild><a href="/dashboard/id-card/card.png?download=1" download><Download aria-hidden /> Download PNG</a></Button>
              <EmailCardButton />
            </div>
          </>
        ) : (
          <div className="mt-6 flex flex-col items-start gap-3">
            <IdCard className="size-10 text-muted-foreground" aria-hidden />
            <p className="text-muted-foreground">
              {member?.status === "pending"
                ? "Your card is created as soon as your application is approved."
                : member?.status === "suspended"
                  ? "Your membership is suspended, so your card is not available."
                  : "ID cards are for approved members."}
            </p>
          </div>
        )}
      </section>
    </main>
  );
}

/** The card image: a cached, short-lived signed URL straight from Storage, loaded first. */
async function Card({ memberId, code }: { memberId: string; code: string }) {
  // Falls back to the same-origin route (session-checked) if signing fails.
  const src = (await cardImageUrl(memberId)) ?? "/dashboard/id-card/card.png";
  return (
    // eslint-disable-next-line @next/next/no-img-element -- private signed URL; no optimisation wanted
    <img
      src={src}
      alt={`DSC member ID card for ${code}`}
      width={1012}
      height={638}
      fetchPriority="high"
      decoding="async"
      className="mt-6 aspect-[1012/638] h-auto w-full rounded-2xl border border-border/60 bg-muted/40 shadow-lg"
    />
  );
}
