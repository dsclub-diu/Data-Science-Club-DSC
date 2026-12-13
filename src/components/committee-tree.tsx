"use client";

import { useEffect, useRef, useState } from "react";
import { Link2, Mail, Phone } from "lucide-react";
import { PersonAvatar } from "@/components/person-avatar";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

/** Public fields only (what committee_rows() returns). */
export type TreePerson = {
  term_id: string;
  term_label: string;
  position_name: string;
  full_name: string | null;
  avatar_url: string | null;
  department: string | null;
  batch: string | null;
  email: string | null;
  linkedin: string | null;
  phone: string | null;
};
export type TreeRow = { tier: number; members: TreePerson[] };

/**
 * Hierarchy tree: one row per tier, thin connectors between rows. Rows wrap on
 * small screens (connectors then simplify to a single vertical line).
 * `compact` (home page): small cards, rows never wrap, connectors always drawn,
 * the whole tree scrolls sideways when it doesn't fit.
 * `animated` (default: interactive and not compact): rows fade/slide in as they
 * scroll into view, connectors draw in (CSS in globals.css, off with reduced motion).
 */
export function CommitteeTree({ rows, interactive = true, compact = false, animated = interactive && !compact }: {
  rows: TreeRow[]; interactive?: boolean; compact?: boolean; animated?: boolean;
}) {
  const [open, setOpen] = useState<TreePerson | null>(null);
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const ol = listRef.current;
    if (!animated || !ol) return;
    const items = [...ol.querySelectorAll<HTMLElement>(".tree-row")];
    const reveal = (el: Element) => el.setAttribute("data-shown", "");
    if (typeof IntersectionObserver === "undefined") { items.forEach(reveal); return; }
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { reveal(e.target); io.unobserve(e.target); }
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.15 });
    items.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [animated, rows]);

  const tree = (
    <ol ref={listRef} className={cn("flex flex-col items-center", compact && "mx-auto w-max min-w-full", animated && "tree-anim")} aria-label="Committee hierarchy">
      {rows.map((row, i) => {
        const many = row.members.length > 1;
        return (
          <li key={row.tier} className="tree-row flex w-full flex-col items-center">
            {i > 0 && <span aria-hidden className={cn("tree-line-v w-px bg-border", compact ? "h-5" : "h-8")} />}
            <ul
              aria-label={rowLabel(row)}
              className={cn(
                "relative flex justify-center",
                compact ? "w-max flex-nowrap gap-x-1" : "w-fit max-w-full flex-wrap gap-x-3 gap-y-6",
                many && (compact ? "pt-5" : "md:pt-6"),
              )}
            >
              {many && (
                // horizontal bar from the first card's centre to the last card's
                <span aria-hidden className={cn("tree-line-h absolute top-0 h-px bg-border", compact ? "right-12 left-12" : "right-16 left-16 hidden md:block")} />
              )}
              {row.members.map((m, k) => (
                <li key={m.term_id} className={cn("tree-item relative flex justify-center", compact ? "w-24" : "w-32")} style={animated ? ({ "--i": k } as React.CSSProperties) : undefined}>
                  {many && <span aria-hidden className={cn("tree-line-v absolute left-1/2 w-px bg-border", compact ? "-top-5 h-5" : "-top-6 hidden h-6 md:block")} />}
                  <Person person={m} big={row.tier <= 2} compact={compact} onOpen={interactive ? () => setOpen(m) : undefined} />
                </li>
              ))}
            </ul>
          </li>
        );
      })}
    </ol>
  );

  return (
    <>
      {compact ? <div className="overflow-x-auto pb-2 [scrollbar-width:thin]">{tree}</div> : tree}
      {interactive && (
        <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
          <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-sm" data-testid="committee-profile">
            {open && <PersonDetails person={open} />}
          </SheetContent>
        </Sheet>
      )}
    </>
  );
}

function Person({ person: m, big, compact, onOpen }: { person: TreePerson; big: boolean; compact: boolean; onOpen?: () => void }) {
  const body = (
    <>
      <PersonAvatar
        name={m.full_name}
        src={m.avatar_url}
        className={cn(
          "ring-2 ring-offset-2 ring-offset-background",
          compact ? "size-14 text-sm" : big ? "size-24 text-2xl" : "size-20 text-lg",
          big ? "ring-brand-green" : "ring-brand-blue/60",
          onOpen && "transition-[transform,box-shadow] duration-300 ease-out group-hover:scale-110 group-focus-visible:scale-110 motion-reduce:transition-none motion-reduce:group-hover:scale-100",
          onOpen && (big ? "group-hover:shadow-[0_0_28px_6px_rgb(108_203_74/0.45)]" : "group-hover:shadow-[0_0_28px_6px_rgb(91_155_255/0.45)]"),
        )}
      />
      <span className={cn("line-clamp-2 font-semibold leading-tight", compact ? "mt-2 text-xs" : "mt-3 text-sm")}>{m.full_name ?? "To be announced"}</span>
      <span className={cn("mt-0.5 line-clamp-2 leading-tight text-muted-foreground", compact ? "text-[10px]" : "text-xs")}>{m.position_name}</span>
    </>
  );
  return onOpen ? (
    <button type="button" onClick={onOpen} className="group flex flex-col items-center rounded-xl p-1 text-center outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      aria-label={`${m.full_name ?? "Unnamed"}, ${m.position_name}. Show details`}>
      {body}
    </button>
  ) : (
    <div className="flex flex-col items-center p-1 text-center">{body}</div>
  );
}

function PersonDetails({ person: m }: { person: TreePerson }) {
  const link = m.linkedin;
  return (
    <div className="flex flex-col items-center px-6 pt-10 text-center">
      <PersonAvatar name={m.full_name} src={m.avatar_url} className="size-40 text-4xl ring-4 ring-brand-green/70 ring-offset-4 ring-offset-background shadow-[0_0_40px_8px_rgb(108_203_74/0.25)]" />
      <SheetHeader className="items-center p-0 pt-4">
        <SheetTitle className="text-2xl">{m.full_name ?? "To be announced"}</SheetTitle>
        <SheetDescription className="text-base">
          <span className="font-medium text-foreground">{m.position_name}</span>
          <span className="block text-sm">Term {m.term_label}</span>
        </SheetDescription>
      </SheetHeader>
      {(m.department || m.batch) && (
        <dl className="mt-6 grid w-full grid-cols-2 gap-3 text-left text-sm">
          {m.department && <div className="rounded-xl border border-border/60 p-3"><dt className="text-xs text-muted-foreground">Department</dt><dd className="font-medium">{m.department}</dd></div>}
          {m.batch && <div className="rounded-xl border border-border/60 p-3"><dt className="text-xs text-muted-foreground">Batch</dt><dd className="font-medium">{m.batch}</dd></div>}
        </dl>
      )}
      <ul className="mt-4 w-full space-y-2 text-left text-sm">
        {m.email && <li><a href={`mailto:${m.email}`} className="flex items-center gap-2 rounded-lg p-2 hover:bg-accent"><Mail className="size-4" aria-hidden /> {m.email}</a></li>}
        {link && <li><a href={link} target="_blank" rel="noopener noreferrer nofollow" className="flex items-center gap-2 rounded-lg p-2 break-all hover:bg-accent"><Link2 className="size-4 shrink-0" aria-hidden /> {/linkedin\.com/i.test(link) ? "LinkedIn profile" : link.replace(/^https?:\/\/(www\.)?/, "")}</a></li>}
        {m.phone && <li><a href={`tel:${m.phone}`} className="flex items-center gap-2 rounded-lg p-2 hover:bg-accent"><Phone className="size-4" aria-hidden /> {m.phone}</a></li>}
      </ul>
    </div>
  );
}

function rowLabel(row: TreeRow) {
  const names = [...new Set(row.members.map((m) => m.position_name))];
  return names.length <= 3 ? names.join(", ") : `Tier ${row.tier} positions`;
}
