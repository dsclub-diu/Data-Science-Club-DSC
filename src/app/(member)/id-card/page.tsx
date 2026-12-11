import Link from "next/link";
import { ArrowRight, Download, IdCard } from "lucide-react";
import { EmailCardButton } from "@/components/member/email-card-button";
import { Button } from "@/components/ui/button";
import { requireUser } from "@/lib/auth";
import { getMyMember } from "@/lib/membership-server";

export const metadata = { title: "ID Card" };

export default async function Page() {
  const { user } = await requireUser();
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
            {/* Served by ./card.png (private bucket, your session only). */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/id-card/card.png?v=${encodeURIComponent(member.updated_at)}`}
              alt={`DSC member ID card for ${member.member_code}`}
              width={1012}
              height={638}
              className="mt-6 h-auto w-full rounded-2xl border border-border/60 shadow-lg"
            />
            <div className="mt-6 flex flex-wrap gap-2">
              <Button asChild><a href="/id-card/card.png?download=1" download><Download aria-hidden /> Download PNG</a></Button>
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
            {(!member || member.status === "rejected") && (
              <Button asChild><Link href="/join">Apply for membership <ArrowRight aria-hidden /></Link></Button>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
