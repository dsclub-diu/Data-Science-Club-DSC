"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { TriangleAlert, UserRoundX } from "lucide-react";
import { toast } from "sonner";
import { dismissCommittee } from "@/app/(admin)/admin/committee/dismiss-actions";
import type { AdminTerm } from "@/components/admin/committee-manager";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Super admin: turn the current committee (or the ticked part of it) into a past committee. */
export function DismissCommittee({ terms, me, superAdminIds, personGrantIds, today }: {
  /** Current terms in active positions, in tree order. */
  terms: AdminTerm[];
  me: { id: string; name: string | null };
  superAdminIds: string[];
  /** People with individually granted permissions, which dismissing doesn't remove. */
  personGrantIds: string[];
  today: string;
}) {
  const uid = useId();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [name, setName] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState(today);
  const [kept, setKept] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState("");
  const [photosFailed, setPhotosFailed] = useState<string[] | null>(null);
  const [skipPhotos, setSkipPhotos] = useState(false);

  const supers = new Set(superAdminIds), grants = new Set(personGrantIds);
  const leaving = terms.filter((t) => !kept.has(t.id));
  const staying = terms.filter((t) => kept.has(t.id));
  const nameOf = (t: AdminTerm) => t.full_name ?? t.email ?? "Unnamed";
  const norm = (s: string | null) => (s ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  const iAmSuper = supers.has(me.id);
  const iLose = !iAmSuper && leaving.some((t) => t.member_id === me.id);
  // A second account of the signed-in person (same name) that is on the committee.
  const myOther = leaving.filter((t) => t.member_id && t.member_id !== me.id && !supers.has(t.member_id) && !!norm(me.name) && norm(t.full_name) === norm(me.name));
  const keepGrants = leaving.filter((t) => t.member_id && grants.has(t.member_id));

  const setKeep = (ids: string[], keep: boolean) => setKept((s) => {
    const n = new Set(s);
    for (const id of ids) if (keep) n.add(id); else n.delete(id);
    return n;
  });
  const reset = () => { setConfirm(""); setPhotosFailed(null); setSkipPhotos(false); };
  const valid = name.trim().length >= 2 && !!startDate && !!endDate && endDate >= startDate && leaving.length > 0 && confirm === "DISMISS" && (!photosFailed || skipPhotos);

  const submit = () => start(async () => {
    try {
      const r = await dismissCommittee({
        name, start_date: startDate, end_date: endDate, term_ids: leaving.map((t) => t.id), keep_ids: staying.map((t) => t.id), confirm: "DISMISS", skip_failed_photos: skipPhotos,
      });
      if (r.ok) { toast.success(r.message, { duration: 10000 }); setOpen(false); reset(); router.push(`/admin/committee/past/${r.id}`); return; }
      if (r.photosFailed) { setPhotosFailed(r.photosFailed); setSkipPhotos(false); }
      toast.error(r.message, { duration: 10000 });
    } catch {
      toast.error("Something went wrong. Reload the page to see whether the committee was dismissed before trying again.", { duration: 12000 });
    }
  });

  return (
    <Dialog open={open} onOpenChange={(v) => { if (pending) return; setOpen(v); if (!v) reset(); }}>
      <DialogTrigger asChild><Button variant="destructive" data-testid="dismiss-committee"><UserRoundX aria-hidden /> Dismiss committee</Button></DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Dismiss the committee</DialogTitle>
          <DialogDescription>Saves these people as a past committee and ends their positions now.</DialogDescription>
        </DialogHeader>
        <form className="min-w-0 space-y-5" onSubmit={(e) => { e.preventDefault(); if (valid && !pending) submit(); }}>
          <div className="grid gap-4 sm:grid-cols-4">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor={`${uid}-name`}>Committee name</Label>
              <Input id={`${uid}-name`} value={name} onChange={(e) => setName(e.target.value)} placeholder="Committee 2026" minLength={2} maxLength={40} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${uid}-start`}>Start date</Label>
              <Input id={`${uid}-start`} type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${uid}-end`}>End date</Label>
              <Input id={`${uid}-end`} type="date" value={endDate} min={startDate || undefined} onChange={(e) => setEndDate(e.target.value)} required />
            </div>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">People to dismiss</legend>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>{leaving.length} of {terms.length} ticked. Untick anyone who stays in the current committee.</span>
              <button type="button" className="underline-offset-4 hover:underline" onClick={() => setKeep(terms.map((t) => t.id), staying.length === 0)}>{staying.length ? "Tick all" : "Untick all"}</button>
            </div>
            <ul className="max-h-64 divide-y divide-border/60 overflow-y-auto rounded-xl border border-border/60">
              {terms.map((t) => (
                <li key={t.id}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-accent/40">
                    <Checkbox checked={!kept.has(t.id)} onCheckedChange={(v) => setKeep([t.id], v !== true)} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium break-words">{nameOf(t)}</span>
                      <span className="block text-xs break-words text-muted-foreground">{t.position_name}</span>
                    </span>
                    {!t.member_id && <Badge variant="outline">No account</Badge>}
                    {t.member_id && supers.has(t.member_id) && <Badge variant="outline" className="border-brand-green/50 text-brand-green-ink">Super admin</Badge>}
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>

          <section className="space-y-2 rounded-xl border border-border/60 bg-muted/40 p-4 text-sm" aria-label="What will happen">
            <h3 className="font-semibold">What will happen</h3>
            <ul className="list-disc space-y-1 pl-5">
              <li><strong>{leaving.length}</strong> {leaving.length === 1 ? "person moves" : "people move"} to the past committee{name.trim() ? ` “${name.trim()}”` : ""}, with a fixed copy of their name, photo and position.</li>
              <li>Their position permissions end immediately. They keep their account, member code and Active or Alumni status.</li>
              <li>{staying.length ? `${staying.length} stay in the current committee: ${staying.map(nameOf).join(", ")}.` : "Nobody stays, so the public page shows “New committee coming soon”."}</li>
              <li>ID cards are redrawn without the position. Super admin rights don&apos;t change.</li>
              <li>No email is sent. An unsent thank-you email is created for you to finish later.</li>
              <li>You can restore the committee until someone is added to a new one.</li>
            </ul>
          </section>

          {(iLose || myOther.length > 0 || keepGrants.length > 0) && (
            <div role="alert" className="flex gap-3 rounded-xl border border-amber-500/50 bg-amber-500/10 p-4 text-sm">
              <TriangleAlert className="size-5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
              <div className="min-w-0 space-y-1.5">
                {iLose && <p><strong>You will lose your own admin access.</strong> You aren&apos;t a super admin.</p>}
                {myOther.length > 0 && (
                  <p className="break-words"><strong>Another account with your name will lose its admin access:</strong> {myOther.map((t) => t.email ?? nameOf(t)).join(", ")}. It isn&apos;t a super admin.
                    {iAmSuper && " The account you are using now is, so it keeps full access."}</p>
                )}
                {keepGrants.length > 0 && <p>These people keep permissions that were given to them individually: {keepGrants.map(nameOf).join(", ")}. Remove those on the Positions page.</p>}
              </div>
            </div>
          )}

          {photosFailed && (
            <div role="alert" className="space-y-3 rounded-xl border border-destructive/50 bg-destructive/10 p-4 text-sm">
              <p><strong>Nothing was changed.</strong> These photos couldn&apos;t be copied: {photosFailed.join(", ")}. Try again, or continue without them.</p>
              <label className="flex items-center gap-2"><Checkbox checked={skipPhotos} onCheckedChange={(v) => setSkipPhotos(v === true)} /> Continue and show initials for anyone whose photo can&apos;t be copied</label>
              {!skipPhotos && <Button type="button" size="sm" variant="outline" onClick={() => setPhotosFailed(null)}>Try copying again</Button>}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-confirm`}>Type DISMISS to confirm</Label>
            <Input id={`${uid}-confirm`} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
          </div>
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline" disabled={pending}>Cancel</Button></DialogClose>
            <Button type="submit" variant="destructive" disabled={!valid} loading={pending}>{pending ? "Dismissing… this can take a minute" : `Dismiss ${leaving.length} ${leaving.length === 1 ? "person" : "people"}`}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
