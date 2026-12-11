"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { CalendarX, ImageUp, Search, Trash2, UserPlus, UserRoundPlus, X } from "lucide-react";
import { toast } from "sonner";
import { addPersonAndAssign, assignTerm, deleteTerm, endTerm, searchCandidates, setCommitteeMemberPhoto, type Candidate } from "@/app/(admin)/admin/committee/actions";
import { CommitteePeople, emptyPerson, PersonFieldsForm, toInput, type CommitteePerson, type PersonFields } from "@/components/admin/committee-people";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { ActionResult } from "@/lib/action-result";
import { formatCalendarDate } from "@/lib/event-format";
import { uploadImage } from "@/lib/upload-image";
import { cn } from "@/lib/utils";

export type AdminTerm = {
  id: string; member_id: string | null; committee_person_id: string | null; full_name: string | null; email: string | null; position_id: string; position_name: string;
  tier: number; position_active: boolean; term_label: string; start_date: string; end_date: string | null; is_current: boolean; can_edit: boolean;
};
type Pos = { id: string; name: string; tier: number; active: boolean };

const field = "w-full rounded-lg border border-input bg-background/60 px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/40";

export function CommitteeManager({ terms, people, positions, isSuperAdmin, defaultLabel, today }: {
  terms: AdminTerm[]; people: CommitteePerson[]; positions: Pos[]; isSuperAdmin: boolean; defaultLabel: string; today: string;
}) {
  const uid = useId();
  const [pending, start] = useTransition();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Candidate[]>([]);
  const [person, setPerson] = useState<Candidate | null>(null);
  const [positionId, setPositionId] = useState("");
  const [label, setLabel] = useState(defaultLabel);
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState("");
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [searched, setSearched] = useState("");
  const [adding, setAdding] = useState<PersonFields | null>(null);
  const run = (fn: () => Promise<ActionResult>, after?: () => void) => start(async () => {
    const r = await fn();
    if (r.ok) { toast.success(r.message ?? "Saved"); after?.(); } else toast.error(r.message, { duration: 8000 });
  });

  useEffect(() => {
    if (person || query.trim().length < 2) { setResults([]); setSearched(""); return; }
    const t = setTimeout(async () => { const r = await searchCandidates(query); setResults(r); setSearched(query); }, 250);
    return () => clearTimeout(t);
  }, [query, person]);

  const groups = [...new Set(terms.map((t) => t.term_label))];
  const typed = query.trim();
  const noMatch = !person && typed.length >= 2 && searched === query && results.length === 0;
  const resetForm = () => { setPerson(null); setQuery(""); setPositionId(""); setEndDate(""); };
  const positionOptions = positions.map((p) => (
    <option key={p.id} value={p.id} disabled={(p.tier <= 2 && !isSuperAdmin)}>
      {p.name}{!p.active ? " (retired)" : ""}{p.tier <= 2 && !isSuperAdmin ? " (super admin)" : ""}
    </option>
  ));

  return (
    <>
      <section className="glass rounded-2xl p-4 sm:p-6" aria-labelledby={`${uid}-assign`}>
        <h2 id={`${uid}-assign`} className="mb-4 flex items-center gap-2 text-lg font-semibold"><UserPlus className="size-5" aria-hidden /> Assign a position</h2>
        <form className="grid gap-4 md:grid-cols-6" onSubmit={(e) => {
          e.preventDefault();
          if (!person) return toast.error("Pick a person first.");
          const holder = person.kind === "person" ? { committee_person_id: person.id } : { member_id: person.id };
          run(() => assignTerm({ ...holder, position_id: positionId, term_label: label, start_date: startDate, end_date: endDate || null }), resetForm);
        }}>
          <div className="relative space-y-1.5 md:col-span-3">
            <label htmlFor={`${uid}-q`} className="text-sm font-medium">Person</label>
            {person ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-brand-green/50 bg-brand-green/10 px-3 py-2 text-sm">
                <span className="truncate"><strong>{person.full_name ?? person.email}</strong> <span className="text-muted-foreground">{person.kind === "person" ? "No account" : person.member_code ?? person.email}</span></span>
                <Button type="button" size="icon" variant="ghost" className="size-6" aria-label="Clear person" onClick={() => setPerson(null)}><X aria-hidden /></Button>
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" aria-hidden />
                  <input id={`${uid}-q`} className={cn(field, "pl-9")} placeholder="Name, email, member code or student ID" value={query}
                    onChange={(e) => setQuery(e.target.value)} autoComplete="off" role="combobox" aria-expanded={results.length > 0 || noMatch} aria-controls={`${uid}-results`} />
                </div>
                {(results.length > 0 || noMatch) && (
                  <ul id={`${uid}-results`} role="listbox" className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-border bg-popover p-1 shadow-lg">
                    {results.map((c) => (
                      <li key={`${c.kind}-${c.id}`} role="option" aria-selected={false}>
                        <button type="button" className="flex w-full flex-col rounded-md px-3 py-2 text-left text-sm hover:bg-accent" onClick={() => setPerson(c)}>
                          <span className="font-medium">{c.full_name ?? c.email}{c.kind === "person" && <Badge variant="outline" className="ml-2 align-middle">No account</Badge>}</span>
                          <span className="text-xs text-muted-foreground">
                            {(c.kind === "person" ? [c.department, c.batch && `Batch ${c.batch}`, c.email] : [c.member_code, c.status, c.email]).filter(Boolean).join(" · ") || "No details"}
                          </span>
                        </button>
                      </li>
                    ))}
                    {noMatch && (
                      <li role="option" aria-selected={false}>
                        <button type="button" className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-accent" onClick={() => setAdding(emptyPerson(typed))}>
                          <UserRoundPlus className="size-4" aria-hidden /> Add &lsquo;{typed}&rsquo; without an account
                        </button>
                      </li>
                    )}
                  </ul>
                )}
              </>
            )}
          </div>
          <div className="space-y-1.5 md:col-span-3">
            <label htmlFor={`${uid}-pos`} className="text-sm font-medium">Position</label>
            <select id={`${uid}-pos`} className={field} value={positionId} onChange={(e) => setPositionId(e.target.value)} required>
              <option value="">Choose…</option>
              {positionOptions}
            </select>
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <label htmlFor={`${uid}-label`} className="text-sm font-medium">Term label</label>
            <input id={`${uid}-label`} className={field} value={label} onChange={(e) => setLabel(e.target.value)} maxLength={40} required />
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <label htmlFor={`${uid}-start`} className="text-sm font-medium">Start date</label>
            <input id={`${uid}-start`} type="date" className={field} value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <label htmlFor={`${uid}-end`} className="text-sm font-medium">End date <span className="font-normal text-muted-foreground">(optional)</span></label>
            <input id={`${uid}-end`} type="date" className={field} value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>
          <div className="md:col-span-6">
            <Button type="submit" disabled={pending || !person || !positionId}><UserPlus aria-hidden /> Assign</Button>
          </div>
        </form>
      </section>

      <Dialog open={!!adding} onOpenChange={(o) => { if (!o) setAdding(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add without an account</DialogTitle>
            <DialogDescription>
              For people who never signed up, e.g. earlier committees. They show on the public committee pages like members; the email stays private.
              If they sign up later, link them from &ldquo;People without an account&rdquo;.
            </DialogDescription>
          </DialogHeader>
          {adding && (
            <form className="space-y-4" onSubmit={(e) => {
              e.preventDefault();
              if (!positionId) return toast.error("Choose a position first.");
              run(() => addPersonAndAssign(toInput(adding), { position_id: positionId, term_label: label, start_date: startDate, end_date: endDate || null }),
                () => { setAdding(null); resetForm(); });
            }}>
              <PersonFieldsForm v={adding} set={setAdding} />
              <div className="space-y-1.5">
                <label htmlFor={`${uid}-add-pos`} className="text-sm font-medium">Position</label>
                <select id={`${uid}-add-pos`} className={field} value={positionId} onChange={(e) => setPositionId(e.target.value)} required>
                  <option value="">Choose…</option>
                  {positionOptions}
                </select>
                <p className="text-xs text-muted-foreground">Term {label || "—"}, {startDate ? formatCalendarDate(startDate) : "—"} → {endDate ? formatCalendarDate(endDate) : "open"} (from the form).</p>
              </div>
              <DialogFooter>
                <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
                <Button type="submit" disabled={pending || adding.full_name.trim().length < 2 || !positionId}><UserPlus aria-hidden /> Add and assign</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {groups.length === 0 ? (
        <p className="glass rounded-2xl p-10 text-center text-muted-foreground">No committee terms yet. Assign the first position above.</p>
      ) : groups.map((g) => (
        <section key={g} className="glass rounded-2xl p-4 sm:p-6" aria-label={`Term ${g}`}>
          <h2 className="mb-3 text-lg font-semibold">{g}</h2>
          <ul className="divide-y divide-border/60 rounded-xl border border-border/60">
            {terms.filter((t) => t.term_label === g).map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
                <div className="min-w-48 flex-1">
                  <p className="font-medium">{t.full_name ?? t.email}{t.committee_person_id && <Badge variant="outline" className="ml-2 align-middle text-[0.7rem]">No account</Badge>}</p>
                  <p className="text-xs text-muted-foreground">{t.position_name}{!t.position_active && " (retired)"}</p>
                </div>
                <p className="text-xs text-muted-foreground">{formatCalendarDate(t.start_date)} → {t.end_date ? formatCalendarDate(t.end_date) : "open"}</p>
                {t.is_current && <Badge variant="outline" className="border-brand-green/40 bg-brand-green/10 text-brand-green-ink">Current</Badge>}
                <div className="flex gap-1">
                  {t.member_id && <MemberPhotoButton profileId={t.member_id} name={t.full_name ?? t.email ?? "this member"} disabled={pending} />}
                  {t.is_current && (
                    <Button size="sm" variant="outline" disabled={pending || !t.can_edit} title={t.can_edit ? undefined : "Super admin only"}
                      onClick={() => run(() => endTerm(t.id, today))}><CalendarX aria-hidden /> End today</Button>
                  )}
                  {confirmId === t.id ? (
                    <Button size="sm" variant="destructive" disabled={pending} onClick={() => run(() => deleteTerm(t.id), () => setConfirmId(null))} onBlur={() => setConfirmId(null)} autoFocus>
                      <Trash2 aria-hidden /> Confirm remove
                    </Button>
                  ) : (
                    <Button size="icon" variant="ghost" disabled={pending || !t.can_edit} aria-label={`Remove ${t.full_name ?? t.email}'s ${t.position_name} term`}
                      title={t.can_edit ? "Remove (for mistakes; ending keeps history)" : "Super admin only"}
                      onClick={() => setConfirmId(t.id)}><Trash2 aria-hidden /></Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <CommitteePeople people={people} />
    </>
  );
}

/** committee.manage: upload a new photo for a committee member with an account (avatars/committee/). */
function MemberPhotoButton({ profileId, name, disabled }: { profileId: string; name: string; disabled: boolean }) {
  const [busy, setBusy] = useState(false);
  const id = useId();
  return (
    <>
      <input id={id} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={disabled || busy}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setBusy(true);
          try {
            const up = await uploadImage(file, "avatars", "committee", 600);
            const r = await setCommitteeMemberPhoto(profileId, up.url);
            if (r.ok) toast.success(r.message ?? "Photo updated."); else toast.error(r.message);
          } catch (err) {
            toast.error(`Upload failed: ${err instanceof Error ? err.message : "please try again"}`);
          } finally {
            setBusy(false);
          }
        }} />
      <label htmlFor={id} aria-label={`Change ${name}'s photo`} title="Change photo"
        className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }), "cursor-pointer", (disabled || busy) && "pointer-events-none opacity-50")}>
        <ImageUp aria-hidden />
      </label>
    </>
  );
}
