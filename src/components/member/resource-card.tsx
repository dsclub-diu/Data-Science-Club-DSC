import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { typeLabel, type Resource } from "@/lib/resources";

/** One resource link. `actions` slot is for moderator/sharer buttons. */
export function ResourceCard({ r, actions, tagHref }: { r: Resource; actions?: React.ReactNode; tagHref?: (t: string) => string }) {
  let host = "";
  try { host = new URL(r.url).hostname.replace(/^www\./, ""); } catch {}
  return (
    <article className="glass flex h-full flex-col rounded-2xl p-5">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Badge variant="outline">{typeLabel(r.type)}</Badge>
        <span className="truncate">{host}</span>
        {r.status !== "approved" && <Badge variant={r.status === "rejected" ? "destructive" : "secondary"} className="ml-auto">{r.status === "pending" ? "Waiting for approval" : "Rejected"}</Badge>}
      </div>
      <h3 className="mt-3 font-semibold">
        <a href={r.url} target="_blank" rel="noopener noreferrer nofollow" className="hover:underline">
          {r.title} <ExternalLink className="inline size-3.5 align-baseline text-muted-foreground" aria-label="(opens in a new tab)" />
        </a>
      </h3>
      {r.description && <p className="mt-2 text-sm text-muted-foreground">{r.description}</p>}
      <div className="mt-auto pt-4">
        {r.tags.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Tags">
            {r.tags.map((t) => <li key={t}>{tagHref
              ? <Link href={tagHref(t)} className="rounded-full bg-muted px-2 py-0.5 text-xs hover:bg-accent">#{t}</Link>
              : <span className="rounded-full bg-muted px-2 py-0.5 text-xs">#{t}</span>}</li>)}
          </ul>
        )}
        <div className="mt-3 flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>{r.author_name ? `Shared by ${r.author_name}` : ""}</span>
          {actions}
        </div>
      </div>
    </article>
  );
}
