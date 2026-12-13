import Link from "next/link";
import { ArrowRight, BarChart3, Brain, Users } from "lucide-react";
import { Hero } from "@/components/hero/hero";
import {
  AboutSection, AnnouncementsSection, CommitteeSection, EventsSection, GalleryStrip, JoinSection,
} from "@/components/home/sections";
import { Button } from "@/components/ui/button";
import { getHomeData } from "@/lib/home";
import { CtaLink } from "@/components/session-ui";

const PILLARS = [
  { icon: BarChart3, title: "Analytics", body: "Hands-on workshops in Python, SQL and visualization." },
  { icon: Brain, title: "Machine Learning", body: "From fundamentals to Kaggle-ready projects." },
  { icon: Users, title: "Community", body: "Study groups, mentors and peers who love data." },
];

// Static, refreshed at most every 5 min; edits call revalidatePublic() (src/lib/public-cache.ts).
export const revalidate = 300;

export default async function HomePage() {
  const home = await getHomeData();
  return (
    <>
      <Hero />
      <main className="relative z-10 w-full">
        <div className="mx-auto w-full max-w-6xl px-4">
        <section className="glass my-16 rounded-2xl p-8 md:my-24 md:p-12">
          <p className="font-heading text-sm font-medium tracking-widest text-brand-blue uppercase">
            Daffodil International University
          </p>
          <h1 className="mt-3 max-w-3xl text-5xl font-bold md:text-6xl">
            Data Science Club. <span className="text-brand-green-ink">In data we trust.</span>
          </h1>
          <p className="mt-5 max-w-xl text-lg text-muted-foreground">
            Learn, build and compete with DIU&apos;s data science community.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg">
              <CtaLink after={<> <ArrowRight /></>} />
            </Button>
            <Button asChild size="lg" variant="outline" className="glass">
              <Link href="/events">Upcoming events</Link>
            </Button>
          </div>
        </section>
        <section className="grid gap-4 md:grid-cols-3" aria-label="What we do">
          {PILLARS.map(({ icon: Icon, title, body }) => (
            <div key={title} className="glass rounded-2xl p-6">
              <Icon className="size-6 text-brand-blue" />
              <h2 className="mt-4 text-xl font-semibold">{title}</h2>
              <p className="mt-1 text-muted-foreground">{body}</p>
            </div>
          ))}
        </section>
        <div className="mt-16 space-y-16 md:mt-24 md:space-y-24">
          <AboutSection block={home.blocks.about} stats={home.stats} />
          <AnnouncementsSection items={home.announcements} />
          <EventsSection id="upcoming-h" title="Upcoming events" events={home.upcoming} empty="No upcoming events right now. Check back soon." />
          <EventsSection id="past-h" title="Past events" events={home.past} past href="/events#past" linkText="All past events" />
          <CommitteeSection committee={home.committee} />
        </div>
        </div>
        {/* Full width: the marquee runs edge to edge. */}
        {home.strip.length > 0 && <div className="mt-16 md:mt-24"><GalleryStrip photos={home.strip} /></div>}
        <div className="mx-auto w-full max-w-6xl px-4 pt-16 pb-20 md:pt-24">
          <JoinSection block={home.blocks.join_cta} />
        </div>
      </main>
    </>
  );
}
