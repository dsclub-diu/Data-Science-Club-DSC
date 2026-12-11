import Link from "next/link";
import { Lock, Pin } from "lucide-react";
import type { Announcement } from "@/lib/announcements";
import { formatDay } from "@/lib/event-format";
import { excerpt, renderMarkdown } from "@/lib/markdown";
import { cn } from "@/lib/utils";

function Meta({ a }: { a: Announcement }) {
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      <time dateTime={a.published_at}>{formatDay(a.published_at)}</time>
      {a.author_name && <span>by {a.author_name}</span>}
      {a.pinned && <span className="inline-flex items-center gap-1 text-brand-green-ink"><Pin className="size-3" aria-hidden /> Pinned</span>}
      {a.audience === "members" && <span className="inline-flex items-center gap-1"><Lock className="size-3" aria-hidden /> Members only</span>}
    </p>
  );
}

/** Full announcements (the /announcements page). Markdown is sanitised by renderMarkdown. */
export function AnnouncementList({ items }: { items: Announcement[] }) {
  return (
    <div className="space-y-4">
      {items.map((a) => (
        <article key={a.id} id={`a-${a.id}`} className={cn("glass scroll-mt-28 rounded-2xl p-5 sm:p-6", a.pinned && "ring-1 ring-brand-green/40")}>
          <Meta a={a} />
          <h2 className="mt-2 text-xl font-semibold">{a.title}</h2>
          <div className="md-prose mt-3" dangerouslySetInnerHTML={{ __html: renderMarkdown(a.body) }} />
        </article>
      ))}
    </div>
  );
}

/** Compact cards for the home page. */
export function AnnouncementCards({ items }: { items: Announcement[] }) {
  return (
    <ul className="grid gap-4 md:grid-cols-3">
      {items.map((a) => (
        <li key={a.id}>
          <Link href={`/announcements#a-${a.id}`} className={cn("glass block h-full rounded-2xl p-5 transition hover:-translate-y-0.5 hover:ring-1 hover:ring-brand-green/50", a.pinned && "ring-1 ring-brand-green/40")}>
            <Meta a={a} />
            <h3 className="mt-2 font-semibold">{a.title}</h3>
            <p className="mt-2 text-sm text-muted-foreground">{excerpt(a.body, 140)}</p>
          </Link>
        </li>
      ))}
    </ul>
  );
}
