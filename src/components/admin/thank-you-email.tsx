"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Eye, RefreshCw, RotateCcw, Send, TriangleAlert, Upload } from "lucide-react";
import { toast } from "sonner";
import { previewThankYou, retryThankYou, saveThankYouSubject, sendThankYou, sendThankYouTest, uploadThankYouHtml } from "@/app/(admin)/admin/committee/past/[id]/actions";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ActionResult } from "@/lib/action-result";
import { GMAIL_CLIP_BYTES, MAX_HTML_BYTES, PLACEHOLDERS } from "@/lib/thank-you-template";
import { cn } from "@/lib/utils";

export type ThankYouRow = {
  key: string; name: string; position: string; email: string | null; optedOut: boolean; canReceive: boolean;
  state: "none" | "queued" | "sending" | "sent" | "failed" | "unknown"; error: string | null; sentAt: string | null;
};

const STATE: Record<Exclude<ThankYouRow["state"], "none">, { label: string; cls: string }> = {
  queued: { label: "Queued", cls: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400" },
  sending: { label: "Sending", cls: "border-brand-blue/40 bg-brand-blue/10 text-brand-blue" },
  sent: { label: "Sent", cls: "border-brand-green/40 bg-brand-green/10 text-brand-green-ink" },
  failed: { label: "Failed", cls: "border-destructive/40 bg-destructive/10 text-destructive" },
  unknown: { label: "Unconfirmed", cls: "border-destructive/40 bg-destructive/10 text-destructive" },
};
const kb = (n: number) => `${Math.max(1, Math.round(n / 1024))} KB`;

export function ThankYouEmail({ committeeId, subject: savedSubject, fileName, hasHtml, bytes, version, previewed, locked, warnings, rows, myEmail, from, quota }: {
  committeeId: string; subject: string; fileName: string | null; hasHtml: boolean; bytes: number; version: number; previewed: boolean; locked: boolean;
  warnings: string[]; rows: ThankYouRow[]; myEmail: string | null; from: string; quota: { remaining: number; limit: number };
}) {
  const uid = useId();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [subject, setSubject] = useState(savedSubject);
  const [unticked, setUnticked] = useState<Set<string>>(new Set());
  const [person, setPerson] = useState(rows[0]?.key ?? "");
  const [preview, setPreview] = useState<{ subject: string; html: string; version: number } | null>(null);
  const [confirming, setConfirming] = useState(false);

  const run = (fn: () => Promise<ActionResult>, after?: () => void) => start(async () => {
    try {
      const r = await fn();
      if (r.ok) toast.success(r.message ?? "Done"); else toast.error(r.message, { duration: 8000 });
      if (r.ok) after?.();
    } catch {
      toast.error("Something went wrong. Refresh the page before trying again.");
    }
  });
  const show = (key: string) => start(async () => {
    try {
      const r = await previewThankYou(committeeId, key);
      if (r.ok && r.data) setPreview(r.data); else if (!r.ok) toast.error(r.message);
    } catch {
      toast.error("The preview couldn't be loaded.");
    }
  });

  const dirty = subject.replace(/\s+/g, " ").trim() !== savedSubject; // the server collapses spaces too
  const current = preview?.version === version ? preview : null; // hide a preview of an older version
  const available = rows.filter((r) => r.canReceive);
  const chosen = available.filter((r) => !unticked.has(r.key));
  const count = (s: ThankYouRow["state"]) => rows.filter((r) => r.state === s).length;
  const setTicked = (keys: string[], on: boolean) => setUnticked((s) => {
    const n = new Set(s);
    for (const k of keys) if (on) n.delete(k); else n.add(k);
    return n;
  });
  const canSend = hasHtml && previewed && !dirty && chosen.length > 0;

  const upload = (file: File) => {
    if (!/\.html?$/i.test(file.name)) return toast.error("Choose an .html file.");
    if (file.size > MAX_HTML_BYTES) return toast.error("That file is larger than 500 KB.");
    const form = new FormData();
    form.set("file", file);
    run(() => uploadThankYouHtml(committeeId, form));
  };

  return (
    <section className="glass space-y-6 rounded-2xl p-4 sm:p-6" aria-labelledby={`${uid}-h`}>
      <div>
        <h2 id={`${uid}-h`} className="text-lg font-semibold">Thank-you email</h2>
        <p className="mt-1 text-sm break-words text-muted-foreground">
          Each person gets their own copy, from {from}. {locked ? "Sending has started, so the subject and file are locked." : "Nothing is sent until you confirm it below."}
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <form className="space-y-1.5" onSubmit={(e) => { e.preventDefault(); run(() => saveThankYouSubject(committeeId, subject)); }}>
          <Label htmlFor={`${uid}-subject`}>Subject</Label>
          <div className="flex gap-2">
            <Input id={`${uid}-subject`} value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} required disabled={locked} />
            <Button type="submit" variant="outline" disabled={locked || pending || !dirty || !subject.trim()}>Save</Button>
          </div>
          {dirty && <p className="text-xs text-amber-700 dark:text-amber-400">Save the subject before previewing or sending.</p>}
        </form>
        <div className="space-y-1.5">
          <Label htmlFor={`${uid}-file`}>HTML file</Label>
          <div className="flex flex-wrap items-center gap-3">
            <input id={`${uid}-file`} type="file" accept=".html,.htm,text/html" className="peer sr-only" disabled={locked || pending}
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f); }} />
            <label htmlFor={`${uid}-file`} className={cn(buttonVariants({ variant: "outline" }), "cursor-pointer peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50", (locked || pending) && "pointer-events-none opacity-50")}>
              <Upload aria-hidden /> {hasHtml ? "Replace file" : "Upload file"}
            </label>
            <span className="min-w-0 text-sm break-all text-muted-foreground">{hasHtml ? `${fileName ?? "Uploaded file"} · ${kb(bytes)}` : "No file yet. Up to 500 KB."}</span>
          </div>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        You can use {PLACEHOLDERS.map((p, i) => <span key={p}>{i > 0 && ", "}<code className="rounded bg-muted px-1 py-0.5">{`{{${p}}}`}</code></span>)} in the subject and the file.
      </p>

      {(warnings.length > 0 || (hasHtml && bytes > GMAIL_CLIP_BYTES)) && (
        <div role="status" className="flex gap-3 rounded-xl border border-amber-500/50 bg-amber-500/10 p-4 text-sm">
          <TriangleAlert className="size-5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
          <ul className="min-w-0 space-y-1.5 break-words">
            {bytes > GMAIL_CLIP_BYTES && <li>The email is {kb(bytes)}. Gmail cuts off messages above about 100 KB, so people may not see the end.</li>}
            {warnings.map((w) => <li key={w}>{w}</li>)}
          </ul>
        </div>
      )}

      {hasHtml && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-0 flex-1 space-y-1.5 sm:max-w-sm">
              <Label htmlFor={`${uid}-person`}>View as</Label>
              <select id={`${uid}-person`} value={person} onChange={(e) => { setPerson(e.target.value); if (current && !dirty) show(e.target.value); }}
                className="w-full rounded-lg border border-input bg-background/60 px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/40">
                {rows.map((r) => <option key={r.key} value={r.key}>{r.name} · {r.position}</option>)}
              </select>
            </div>
            <Button variant="outline" disabled={pending || dirty || !person} onClick={() => show(person)}><Eye aria-hidden /> Preview</Button>
            <Button variant="outline" disabled={pending || dirty || !person || !myEmail} title={myEmail ? `One copy to ${myEmail}` : "Your account has no email"}
              onClick={() => run(() => sendThankYouTest(committeeId, person))}><Send aria-hidden /> Send test to me</Button>
          </div>
          {current && (
            <div className="overflow-hidden rounded-xl border border-border/60">
              <p className="border-b border-border/60 bg-muted/40 px-4 py-2 text-sm break-words"><span className="text-muted-foreground">Subject:</span> {current.subject}</p>
              {/* sandbox="" = no scripts, no forms, no access to this site. */}
              <iframe title="Email preview" sandbox="" referrerPolicy="no-referrer" srcDoc={current.html} className="h-[36rem] w-full bg-white" />
            </div>
          )}
        </div>
      )}

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-semibold">Recipients</h3>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
            <span>{count("queued") + count("sending")} queued · {count("sent")} sent · {count("failed") + count("unknown")} failed</span>
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(() => router.refresh())}><RefreshCw aria-hidden /> Refresh</Button>
            {count("failed") > 0 && <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => retryThankYou(committeeId))}><RotateCcw aria-hidden /> Retry failed</Button>}
          </div>
        </div>
        {available.length > 0 && (
          <label className="flex items-center gap-3 px-3 text-sm">
            <Checkbox checked={chosen.length === available.length ? true : chosen.length ? "indeterminate" : false} onCheckedChange={(v) => setTicked(available.map((r) => r.key), v === true)} />
            {chosen.length} of {available.length} ticked
          </label>
        )}
        <ul className="divide-y divide-border/60 rounded-xl border border-border/60">
          {rows.map((r) => (
            <li key={r.key}>
              <label className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-sm", r.canReceive && "cursor-pointer hover:bg-accent/40")}>
                <Checkbox disabled={!r.canReceive} checked={r.canReceive && !unticked.has(r.key)} onCheckedChange={(v) => setTicked([r.key], v === true)} />
                <span className="min-w-0 flex-1 basis-48">
                  <span className="block font-medium break-words">{r.name}</span>
                  <span className="block text-xs break-words text-muted-foreground">{r.position}{r.email && ` · ${r.email}`}</span>
                </span>
                {r.state !== "none" ? <Badge variant="outline" className={STATE[r.state].cls}>{STATE[r.state].label}{r.state === "sent" && r.sentAt ? ` · ${r.sentAt}` : ""}</Badge>
                  : !r.email ? <Badge variant="outline" className="text-muted-foreground">No email</Badge>
                  : r.optedOut ? <Badge variant="outline" className="text-muted-foreground" title="They turned off club emails in their profile">Opted out of emails</Badge> : null}
                {r.error && r.state !== "sent" && <span className="w-full pl-7 text-xs break-words text-muted-foreground">{r.state === "queued" ? "Will retry automatically. " : ""}{r.error}</span>}
              </label>
            </li>
          ))}
        </ul>
        {count("unknown") > 0 && (
          <p className="text-xs text-muted-foreground">Unconfirmed: the connection dropped while sending, so the email may have arrived. It isn&apos;t retried, because that could send a second copy. Check with the person, or the club&apos;s Sent folder.</p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button disabled={!canSend || pending} onClick={() => setConfirming(true)}><Send aria-hidden /> Send to all{chosen.length ? ` (${chosen.length})` : ""}</Button>
          <span className="text-xs text-muted-foreground">
            {!hasHtml ? "Upload the HTML file first." : dirty ? "Save the subject first." : !previewed ? "Preview the email first." : `Up to ${quota.remaining} more emails can go out today (limit ${quota.limit}). The rest wait for tomorrow.`}
          </span>
        </div>
      </div>

      <Dialog open={confirming} onOpenChange={(v) => !pending && setConfirming(v)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Send to {chosen.length} {chosen.length === 1 ? "person" : "people"}?</DialogTitle>
            <DialogDescription>Each person gets one separate email. After this the subject and file can&apos;t be changed, and sent emails can&apos;t be recalled.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild><Button variant="outline" disabled={pending}>Cancel</Button></DialogClose>
            <Button loading={pending} onClick={() => run(() => sendThankYou(committeeId, chosen.map((r) => r.key), version), () => setConfirming(false))}>
              Send {chosen.length} {chosen.length === 1 ? "email" : "emails"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
