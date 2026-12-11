"use client";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useEffect, useId, useState, useTransition } from "react";
import { ImagePlus, Link2, Pencil, Search, Trash2, UserRoundX, X } from "lucide-react";
import { toast } from "sonner";
import { deletePerson, linkPerson, searchAccounts, updatePerson, type Candidate, type PersonInput } from "@/app/(admin)/admin/committee/actions";
import { PersonAvatar } from "@/components/person-avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ActionResult } from "@/lib/action-result";
import { DEPARTMENTS } from "@/lib/membership-data";
import { uploadImage } from "@/lib/upload-image";

export type CommitteePerson = {
  id: string; full_name: string; photo_url: string | null; department: string | null; batch: string | null; email: string | null;
  linkedin_url: string | null; facebook_url: string | null; terms: number; positions: string | null;
};

export type PersonFields = { full_name: string; photo_url: string; department: string; batch: string; email: string; linkedin_url: string; facebook_url: string };
export const emptyPerson = (name = ""): PersonFields => ({ full_name: name, photo_url: "", department: "", batch: "", email: "", linkedin_url: "", facebook_url: "" });
export const toInput = (v: PersonFields): PersonInput => ({ ...v });

/** Name, photo, department, batch, email (+ links when `links`). Shared by "add without an account" and "edit". */
export function PersonFieldsForm({ v, set, links = false }: { v: PersonFields; set: (v: PersonFields) => void; links?: boolean }) {
  const uid = useId();
  const [uploading, setUploading] = useState(false);
  const f = (k: keyof PersonFields) => ({ value: v[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => set({ ...v, [k]: e.target.value }) });
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-1.5 sm:col-span-2">
        <Label htmlFor={`${uid}-name`}>Full name</Label>
        <Input id={`${uid}-name`} {...f("full_name")} required minLength={2} maxLength={120} autoComplete="off" />
      </div>
      <div className="flex items-center gap-3 sm:col-span-2">
        <PersonAvatar name={v.full_name} src={v.photo_url || null} className="size-14" />
        <div className="space-y-1">
          <Label htmlFor={`${uid}-photo`} className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "cursor-pointer has-disabled:opacity-60")}>
            <ImagePlus className="size-4" aria-hidden /> {uploading ? "Uploading…" : v.photo_url ? "Change photo" : "Upload photo"} <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <input id={`${uid}-photo`} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={uploading}
            onChange={async (e) => {
              const file = e.target.files?.[0]; e.target.value = "";
              if (!file) return;
              setUploading(true);
              try { const up = await uploadImage(file, "avatars", "committee", 600); set({ ...v, photo_url: up.url }); }
              catch (err) { toast.error(err instanceof Error ? err.message : "Upload failed."); }
              finally { setUploading(false); }
            }} />
          {v.photo_url && <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => set({ ...v, photo_url: "" })}><X aria-hidden /> Remove photo</Button>}
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${uid}-dept`}>Department <span className="font-normal text-muted-foreground">(optional)</span></Label>
        <Input id={`${uid}-dept`} list={`${uid}-dept-list`} {...f("department")} maxLength={80} />
        <datalist id={`${uid}-dept-list`}>{DEPARTMENTS.map((d) => <option key={d} value={d} />)}</datalist>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${uid}-batch`}>Batch <span className="font-normal text-muted-foreground">(optional)</span></Label>
        <Input id={`${uid}-batch`} {...f("batch")} maxLength={20} />
      </div>
      <div className="space-y-1.5 sm:col-span-2">
        <Label htmlFor={`${uid}-email`}>Email <span className="font-normal text-muted-foreground">(optional, never shown publicly)</span></Label>
        <Input id={`${uid}-email`} type="email" {...f("email")} maxLength={320} />
      </div>
      {links && (
        <>
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-li`}>LinkedIn <span className="font-normal text-muted-foreground">(optional)</span></Label>
            <Input id={`${uid}-li`} type="url" placeholder="https://linkedin.com/in/…" {...f("linkedin_url")} maxLength={500} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-fb`}>Facebook <span className="font-normal text-muted-foreground">(optional)</span></Label>
            <Input id={`${uid}-fb`} type="url" placeholder="https://facebook.com/…" {...f("facebook_url")} maxLength={500} />
          </div>
        </>
      )}
    </div>
  );
}

const fieldsOf = (p: CommitteePerson): PersonFields => ({
  full_name: p.full_name, photo_url: p.photo_url ?? "", department: p.department ?? "", batch: p.batch ?? "",
  email: p.email ?? "", linkedin_url: p.linkedin_url ?? "", facebook_url: p.facebook_url ?? "",
});

/** The "People without an account" panel: edit, delete, link to account. */
export function CommitteePeople({ people }: { people: CommitteePerson[] }) {
  const uid = useId();
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState<{ id: string; v: PersonFields } | null>(null);
  const [linking, setLinking] = useState<CommitteePerson | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const run = (fn: () => Promise<ActionResult>, after?: () => void) => start(async () => {
    const r = await fn();
    if (r.ok) { toast.success(r.message ?? "Saved"); after?.(); } else toast.error(r.message, { duration: 8000 });
  });

  return (
    <section className="glass rounded-2xl p-4 sm:p-6" aria-labelledby={`${uid}-h`}>
      <h2 id={`${uid}-h`} className="mb-1 flex items-center gap-2 text-lg font-semibold"><UserRoundX className="size-5" aria-hidden /> People without an account</h2>
      <p className="mb-4 text-sm text-muted-foreground">
        Added by name for past committees. They appear on the public committee pages like members (never their email).
        When one of them signs up, use &ldquo;Link to account&rdquo; to move their terms onto the real profile.
      </p>
      {people.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border/70 p-6 text-center text-sm text-muted-foreground">
          None yet. In &ldquo;Assign a position&rdquo;, search for a name that doesn&rsquo;t exist to add one.
        </p>
      ) : (
        <ul className="divide-y divide-border/60 rounded-xl border border-border/60" aria-label="People without an account">
          {people.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
              <PersonAvatar name={p.full_name} src={p.photo_url} className="size-9" />
              <div className="min-w-48 flex-1">
                <p className="font-medium">{p.full_name}</p>
                <p className="text-xs text-muted-foreground">
                  {[p.department, p.batch && `Batch ${p.batch}`, p.email].filter(Boolean).join(" · ") || "No details"}
                </p>
                <p className="text-xs text-muted-foreground">{p.terms ? p.positions : "No terms"}</p>
              </div>
              <div className="flex flex-wrap gap-1">
                <Button size="sm" variant="outline" disabled={pending} onClick={() => setEditing({ id: p.id, v: fieldsOf(p) })} aria-label={`Edit ${p.full_name}`}>
                  <Pencil aria-hidden /> Edit
                </Button>
                <Button size="sm" variant="outline" disabled={pending} onClick={() => setLinking(p)} aria-label={`Link ${p.full_name} to an account`}>
                  <Link2 aria-hidden /> Link to account
                </Button>
                {confirmId === p.id ? (
                  <Button size="sm" variant="destructive" disabled={pending} autoFocus onBlur={() => setConfirmId(null)}
                    onClick={() => run(() => deletePerson(p.id), () => setConfirmId(null))}><Trash2 aria-hidden /> Confirm delete</Button>
                ) : (
                  <Button size="icon" variant="ghost" disabled={pending || p.terms > 0} aria-label={`Delete ${p.full_name}`}
                    title={p.terms > 0 ? "Remove their terms first (or link them to an account)" : "Delete"}
                    onClick={() => setConfirmId(p.id)}><Trash2 aria-hidden /></Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={!!editing} onOpenChange={(o) => { if (!o) setEditing(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit person</DialogTitle>
            <DialogDescription>Changes show on the public committee pages right away and are kept in the audit log.</DialogDescription>
          </DialogHeader>
          {editing && (
            <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(() => updatePerson(editing.id, toInput(editing.v)), () => setEditing(null)); }}>
              <PersonFieldsForm v={editing.v} set={(v) => setEditing({ ...editing, v })} links />
              <DialogFooter>
                <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
                <Button type="submit" disabled={pending}>Save</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <LinkDialog person={linking} onClose={() => setLinking(null)} run={run} pending={pending} />
    </section>
  );
}

function LinkDialog({ person, onClose, run, pending }: {
  person: CommitteePerson | null; onClose: () => void; pending: boolean;
  run: (fn: () => Promise<ActionResult>, after?: () => void) => void;
}) {
  const uid = useId();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Candidate[]>([]);
  const [account, setAccount] = useState<Candidate | null>(null);
  useEffect(() => { if (person) { setQuery(person.full_name); setAccount(null); } }, [person]);
  useEffect(() => {
    if (!person || account || query.trim().length < 2) { setResults([]); return; }
    const t = setTimeout(async () => setResults(await searchAccounts(query)), 250);
    return () => clearTimeout(t);
  }, [query, account, person]);

  return (
    <Dialog open={!!person} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Link {person?.full_name} to an account</DialogTitle>
          <DialogDescription>
            Their {person?.terms === 1 ? "term moves" : `${person?.terms ?? 0} terms move`} to the account you pick, and the name-only record is removed.
            The committee pages then show the account&rsquo;s own name, photo and visibility settings. This is logged in the audit log.
          </DialogDescription>
        </DialogHeader>
        {person && (
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (account) run(() => linkPerson(person.id, account.id), onClose); }}>
            <div className="relative space-y-1.5">
              <Label htmlFor={`${uid}-q`}>Account</Label>
              {account ? (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-brand-green/50 bg-brand-green/10 px-3 py-2 text-sm">
                  <span className="truncate"><strong>{account.full_name ?? account.email}</strong> <span className="text-muted-foreground">{account.member_code ?? account.email}</span></span>
                  <Button type="button" size="icon" variant="ghost" className="size-6" aria-label="Clear account" onClick={() => setAccount(null)}><X aria-hidden /></Button>
                </div>
              ) : (
                <>
                  <div className="relative">
                    <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" aria-hidden />
                    <Input id={`${uid}-q`} className="pl-9" placeholder="Name, email, member code or student ID" value={query} autoComplete="off"
                      onChange={(e) => setQuery(e.target.value)} role="combobox" aria-expanded={results.length > 0} aria-controls={`${uid}-results`} />
                  </div>
                  {results.length > 0 && (
                    <ul id={`${uid}-results`} role="listbox" className="max-h-60 overflow-auto rounded-lg border border-border bg-popover p-1">
                      {results.map((c) => (
                        <li key={c.id} role="option" aria-selected={false}>
                          <button type="button" className="flex w-full flex-col rounded-md px-3 py-2 text-left text-sm hover:bg-accent" onClick={() => setAccount(c)}>
                            <span className="font-medium">{c.full_name ?? c.email}</span>
                            <span className="text-xs text-muted-foreground">{[c.member_code, c.status, c.email].filter(Boolean).join(" · ")}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
            <DialogFooter>
              <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
              <Button type="submit" disabled={pending || !account}><Link2 aria-hidden /> Link and move terms</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
