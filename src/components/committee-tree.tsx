"use client";

import { useState } from "react";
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
 */
export function CommitteeTree({ rows, interactive = true }: { rows: TreeRow[]; interactive?: boolean }) {
  const [open, setOpen] = useState<TreePerson | null>(null);
  return (
    <>
      <ol className="flex flex-col items-center" aria-label="Committee hierarchy">
        {rows.map((row, i) => (
          <li key={row.tier} className="flex w-full flex-col items-center">
            {i > 0 && <span aria-hidden className="h-8 w-px bg-border" />}
            <ul
              aria-label={rowLabel(row)}
              className={cn(
                "relative flex w-fit max-w-full flex-wrap justify-center gap-x-3 gap-y-6",
                row.members.length > 1 && "md:pt-6",
              )}
            >
              {row.members.length > 1 && (
                // horizontal bar from the first card's centre to the last card's (cards are w-32)
                <span aria-hidden className="absolute top-0 right-16 left-16 hidden h-px bg-border md:block" />
              )}
              {row.members.map((m) => (
                <li key={m.term_id} className="relative flex w-32 justify-center">
                  {row.members.length > 1 && <span aria-hidden className="absolute -top-6 left-1/2 hidden h-6 w-px bg-border md:block" />}
                  <Person person={m} big={row.tier <= 2} onOpen={interactive ? () => setOpen(m) : undefined} />
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
      {interactive && (
        <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
          <SheetContent side="right" className="w-full sm:max-w-sm">
            {open && <PersonDetails person={open} />}
          </SheetContent>
        </Sheet>
      )}
    </>
  );
}

function Person({ person: m, big, onOpen }: { person: TreePerson; big: boolean; onOpen?: () => void }) {
  const body = (
    <>
      <PersonAvatar
        name={m.full_name}
        src={m.avatar_url}
        className={cn("ring-2 ring-offset-2 ring-offset-background transition-transform", big ? "size-24 text-2xl ring-brand-green" : "size-20 text-lg ring-brand-blue/60", onOpen && "group-hover:scale-105")}
      />
      <span className="mt-3 line-clamp-2 text-sm font-semibold leading-tight">{m.full_name ?? "To be announced"}</span>
      <span className="mt-0.5 line-clamp-2 text-xs leading-tight text-muted-foreground">{m.position_name}</span>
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
      <PersonAvatar name={m.full_name} src={m.avatar_url} className="size-32 text-3xl" />
      <SheetHeader className="items-center p-0 pt-4">
        <SheetTitle className="text-2xl">{m.full_name ?? "To be announced"}</SheetTitle>
        <SheetDescription>{m.position_name} · {m.term_label}</SheetDescription>
      </SheetHeader>
      {(m.department || m.batch) && (
        <dl className="mt-6 grid w-full grid-cols-2 gap-3 text-left text-sm">
          {m.department && <div className="rounded-xl border border-border/60 p-3"><dt className="text-xs text-muted-foreground">Department</dt><dd className="font-medium">{m.department}</dd></div>}
          {m.batch && <div className="rounded-xl border border-border/60 p-3"><dt className="text-xs text-muted-foreground">Batch</dt><dd className="font-medium">{m.batch}</dd></div>}
        </dl>
      )}
      <ul className="mt-4 w-full space-y-2 text-left text-sm">
        {m.email && <li><a href={`mailto:${m.email}`} className="flex items-center gap-2 rounded-lg p-2 hover:bg-accent"><Mail className="size-4" aria-hidden /> {m.email}</a></li>}
        {link && <li><a href={link} target="_blank" rel="noopener noreferrer nofollow" className="flex items-center gap-2 rounded-lg p-2 break-all hover:bg-accent"><Link2 className="size-4 shrink-0" aria-hidden /> {link.replace(/^https?:\/\/(www\.)?/, "")}</a></li>}
        {m.phone && <li><a href={`tel:${m.phone}`} className="flex items-center gap-2 rounded-lg p-2 hover:bg-accent"><Phone className="size-4" aria-hidden /> {m.phone}</a></li>}
      </ul>
    </div>
  );
}

function rowLabel(row: TreeRow) {
  const names = [...new Set(row.members.map((m) => m.position_name))];
  return names.length <= 3 ? names.join(", ") : `Tier ${row.tier} positions`;
}
