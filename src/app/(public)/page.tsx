import Link from "next/link";
import { ArrowRight, BarChart3, Brain, Users } from "lucide-react";
import { Hero } from "@/components/hero/hero";
import { Button } from "@/components/ui/button";

const PILLARS = [
  { icon: BarChart3, title: "Analytics", body: "Hands-on workshops in Python, SQL and visualization." },
  { icon: Brain, title: "Machine Learning", body: "From fundamentals to Kaggle-ready projects." },
  { icon: Users, title: "Community", body: "Study groups, mentors and peers who love data." },
];

export default function HomePage() {
  return (
    <>
      <Hero />
      <main className="relative z-10 mx-auto w-full max-w-6xl px-4">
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
              <Link href="/join">Join the club <ArrowRight /></Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="glass">
              <Link href="/events">Upcoming events</Link>
            </Button>
          </div>
        </section>
        <section className="grid gap-4 pb-20 md:grid-cols-3">
          {PILLARS.map(({ icon: Icon, title, body }) => (
            <div key={title} className="glass rounded-2xl p-6">
              <Icon className="size-6 text-brand-blue" />
              <h2 className="mt-4 text-xl font-semibold">{title}</h2>
              <p className="mt-1 text-muted-foreground">{body}</p>
            </div>
          ))}
        </section>
      </main>
    </>
  );
}
