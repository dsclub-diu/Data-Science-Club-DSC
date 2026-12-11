import Image from "next/image";
import Link from "next/link";
import { ArrowRight, CalendarDays, Images, Megaphone, UserPlus, Users } from "lucide-react";
import { AnnouncementCards } from "@/components/announcement-list";
import { CommitteeTree, type TreeRow } from "@/components/committee-tree";
import { EventCard } from "@/components/event-card";
import { Button } from "@/components/ui/button";
import type { Announcement } from "@/lib/announcements";
import type { ClubEvent } from "@/lib/events";
import type { HomeBlock, SiteStats, StripPhoto } from "@/lib/home";
import { canOptimizeImage } from "@/lib/image-src";
import { renderMarkdown } from "@/lib/markdown";

function SectionHead({ id, icon: Icon, title, href, linkText }: { id: string; icon: React.ElementType; title: string; href?: string; linkText?: string }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <h2 id={id} className="flex items-center gap-2 text-2xl font-bold md:text-3xl"><Icon className="size-6 text-brand-blue" aria-hidden /> {title}</h2>
      {href && <Link href={href} className="inline-flex items-center gap-1 text-sm font-medium text-brand-blue hover:underline">{linkText} <ArrowRight className="size-4" aria-hidden /></Link>}
    </div>
  );
}

const nf = new Intl.NumberFormat("en-US");

export function AboutSection({ block, stats }: { block?: HomeBlock; stats: SiteStats | null }) {
  const tiles = stats ? [
    ["Active members", stats.members], ["Events held", stats.events_held], ["Committee", stats.committee], ["Photos", stats.photos],
  ] as const : [];
  return (
    <section aria-labelledby="about-h" className="glass rounded-2xl p-6 md:p-10">
      <div className="grid gap-8 lg:grid-cols-[1.3fr_1fr] lg:items-center">
        <div>
          <h2 id="about-h" className="text-2xl font-bold md:text-3xl">{block?.title ?? "About the club"}</h2>
          {block?.body && <div className="md-prose mt-4 text-base text-muted-foreground" dangerouslySetInnerHTML={{ __html: renderMarkdown(block.body) }} />}
        </div>
        {tiles.length > 0 && (
          <dl className="grid grid-cols-2 gap-3">
            {tiles.map(([label, n]) => (
              <div key={label} className="rounded-xl border border-border/60 bg-background/40 p-4 text-center">
                <dd className="font-heading text-3xl font-bold text-brand-green-ink md:text-4xl">{nf.format(n)}</dd>
                <dt className="mt-1 text-xs text-muted-foreground">{label}</dt>
              </div>
            ))}
          </dl>
        )}
      </div>
    </section>
  );
}

export function AnnouncementsSection({ items }: { items: Announcement[] }) {
  if (!items.length) return null;
  return (
    <section aria-labelledby="ann-h">
      <SectionHead id="ann-h" icon={Megaphone} title="Announcements" href="/announcements" linkText="All announcements" />
      <AnnouncementCards items={items} />
    </section>
  );
}

export function EventsSection({ id, title, events, past = false, empty }: { id: string; title: string; events: ClubEvent[]; past?: boolean; empty?: string }) {
  if (!events.length && !empty) return null;
  return (
    <section aria-labelledby={id}>
      <SectionHead id={id} icon={CalendarDays} title={title} href="/events" linkText="All events" />
      {events.length ? (
        <ul className="grid gap-4 lg:grid-cols-3">{events.map((e) => <EventCard key={e.id} event={e} past={past} />)}</ul>
      ) : (
        <p className="glass rounded-2xl p-8 text-center text-muted-foreground">{empty}</p>
      )}
    </section>
  );
}

export function CommitteeSection({ committee }: { committee: { rows: TreeRow[]; termLabel: string | null; count: number } | null }) {
  if (!committee?.rows.length) return null;
  return (
    <section aria-labelledby="com-h" className="glass rounded-2xl p-6 md:p-10">
      <SectionHead id="com-h" icon={Users} title={`Committee${committee.termLabel ? ` ${committee.termLabel}` : ""}`} href="/committee" linkText={`Meet all ${committee.count}`} />
      <CommitteeTree rows={committee.rows} interactive={false} />
    </section>
  );
}

export function GalleryStrip({ photos }: { photos: StripPhoto[] }) {
  if (!photos.length) return null;
  return (
    <section aria-labelledby="gal-h">
      <SectionHead id="gal-h" icon={Images} title="Gallery" href="/gallery" linkText="All albums" />
      <ul className="glass flex snap-x gap-3 overflow-x-auto rounded-2xl p-3 [scrollbar-width:thin]">
        {photos.map((p, i) => (
          <li key={p.id} className="shrink-0 snap-start">
            <Link href={`/gallery/${p.album_slug}`} className="block overflow-hidden rounded-xl focus-visible:outline-2 focus-visible:outline-ring">
              <Image src={p.image_url} alt={p.alt} width={p.width && p.height ? Math.round((p.width / p.height) * 200) : 300} height={200}
                sizes="300px" loading={i < 4 ? "eager" : "lazy"} unoptimized={!canOptimizeImage(p.image_url)}
                className="h-40 w-auto max-w-none object-cover transition-transform duration-500 hover:scale-[1.03] motion-reduce:transition-none sm:h-48" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function JoinSection({ block, cta }: { block?: HomeBlock; cta: { href: string; label: string; kind: "join" | "application" | "dashboard" } }) {
  return (
    <section aria-labelledby="join-h" className="glass relative overflow-hidden rounded-2xl p-8 text-center md:p-12">
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-br from-brand-green/15 via-transparent to-brand-blue/15" />
      <div className="relative">
        <h2 id="join-h" className="text-3xl font-bold md:text-4xl">{block?.title ?? "Join the club"}</h2>
        {block?.body && <div className="md-prose mx-auto mt-4 max-w-2xl text-base text-muted-foreground" dangerouslySetInnerHTML={{ __html: renderMarkdown(block.body) }} />}
        <Button asChild size="lg" className="mt-6"><Link href={cta.href}><UserPlus aria-hidden /> {cta.kind === "join" ? "Apply for membership" : cta.label}</Link></Button>
      </div>
    </section>
  );
}
