"use client";

import { useState, useTransition } from "react";
import { Eye, EyeOff, Lock, Mail, Pencil, Pin, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteAnnouncement, emailAnnouncement, saveAnnouncement, setAnnouncementStatus } from "@/app/(dashboard)/dashboard/announce/actions";
import { AudiencePicker, type Segment } from "@/components/ec/audience-picker";
import { MarkdownField } from "@/components/ec/markdown-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import type { ActionResult } from "@/lib/action-result";
import type { Announcement } from "@/lib/announcements";
import type { Audience } from "@/lib/bulk-email-types";
import { formatInstant } from "@/lib/event-format";
import { cn } from "@/lib/utils";

const field = "w-full rounded-lg border border-input bg-background/60 px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/40";

export function AnnouncementManager({ items, userId, canModerate, canEmail, canEmailAll, segments }: {
  items: Announcement[]; userId: string; canModerate: boolean; canEmail: boolean; canEmailAll: boolean; segments: Segment[];
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState<"public" | "members">("public");
  const [pinned, setPinned] = useState(false);
  const defaultAudience: Audience = canEmailAll ? { scope: "all", includeAlumni: false } : { scope: "segment", department: "", batch: "", includeAlumni: false };
  const [sendEmail, setSendEmail] = useState(false);
  const [mailTo, setMailTo] = useState<Audience>(defaultAudience);
  const [emailingId, setEmailingId] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const run = (fn: () => Promise<ActionResult>, after?: () => void) => start(async () => {
    const r = await fn();
    if (r.ok) { toast.success(r.message ?? "Done"); after?.(); } else toast.error(r.message, { duration: 8000 });
  });
  const reset = () => { setEditingId(null); setTitle(""); setBody(""); setAudience("public"); setPinned(false); setSendEmail(false); setMailTo(defaultAudience); };
  const edit = (a: Announcement) => {
    setEditingId(a.id); setTitle(a.title); setBody(a.body); setAudience(a.audience); setPinned(a.pinned); setSendEmail(false);
    document.getElementById("composer")?.scrollIntoView({ behavior: "smooth" });
  };
  const mine = (a: Announcement) => a.created_by === userId;

  return (
    <>
      <form id="composer" className="glass scroll-mt-24 space-y-5 rounded-2xl p-4 sm:p-6" onSubmit={(e) => {
        e.preventDefault();
        run(() => saveAnnouncement(editingId, { title, body, audience, pinned }, sendEmail ? mailTo : null), reset);
      }}>
        <h2 className="text-lg font-semibold">{editingId ? "Edit announcement" : "New announcement"}</h2>
        <div className="space-y-1.5">
          <label htmlFor="ann-title" className="text-sm font-medium">Title</label>
          <input id="ann-title" className={field} value={title} maxLength={150} onChange={(e) => setTitle(e.target.value)} required />
        </div>
        <MarkdownField label="Body" value={body} onChange={setBody} previewTitle={title || "Title"} />
        <div className="flex flex-wrap items-center gap-6">
          <div className="space-y-1">
            <label htmlFor="ann-aud" className="text-sm font-medium">Who can see it</label>
            <select id="ann-aud" className={field} value={audience} onChange={(e) => setAudience(e.target.value as "public" | "members")}>
              <option value="public">Everyone (public)</option>
              <option value="members">Signed-in active members</option>
            </select>
          </div>
          <label className="flex items-center gap-2 text-sm"><Switch checked={pinned} onCheckedChange={setPinned} aria-label="Pin to top" /> Pin to top</label>
          {canEmail && (
            <label className="flex items-center gap-2 text-sm"><Switch checked={sendEmail} onCheckedChange={setSendEmail} aria-label="Also email it" /> Also email it</label>
          )}
        </div>
        {canEmail && sendEmail && <AudiencePicker canAll={canEmailAll} segments={segments} value={mailTo} onChange={setMailTo} />}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending || title.trim().length < 3 || !body.trim()}><Send aria-hidden /> {editingId ? "Save" : sendEmail ? "Publish and email" : "Publish"}</Button>
          {editingId && <Button type="button" variant="ghost" onClick={reset}>Cancel edit</Button>}
        </div>
      </form>

      <section className="space-y-3" aria-labelledby="ann-list">
        <h2 id="ann-list" className="text-lg font-semibold">{canModerate ? "All announcements" : "Announcements"}</h2>
        {items.length === 0 && <p className="glass rounded-2xl p-8 text-center text-muted-foreground">No announcements yet.</p>}
        {items.map((a) => {
          const canEdit = mine(a) || canModerate;
          return (
            <article key={a.id} className={cn("glass rounded-2xl p-4 sm:p-5", a.status === "hidden" && "opacity-70")}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h3 className="font-semibold">{a.title}</h3>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    {formatInstant(a.published_at)}{a.author_name && <> · {a.author_name}</>}
                    {a.pinned && <Badge variant="outline"><Pin aria-hidden /> Pinned</Badge>}
                    {a.audience === "members" && <Badge variant="outline"><Lock aria-hidden /> Members</Badge>}
                    {a.status === "hidden" && <Badge variant="destructive">Hidden</Badge>}
                    {a.emailed_at && <Badge variant="outline"><Mail aria-hidden /> Emailed</Badge>}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1">
                  {canEdit && <Button size="sm" variant="outline" onClick={() => edit(a)}><Pencil aria-hidden /> Edit</Button>}
                  {canModerate && (a.status === "published"
                    ? <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => setAnnouncementStatus(a.id, "hidden"))}><EyeOff aria-hidden /> Hide</Button>
                    : <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => setAnnouncementStatus(a.id, "published"))}><Eye aria-hidden /> Unhide</Button>)}
                  {canEmail && !a.emailed_at && a.status === "published" && (
                    <Button size="sm" variant="outline" onClick={() => setEmailingId(emailingId === a.id ? null : a.id)}><Mail aria-hidden /> Email</Button>
                  )}
                  {canEdit && (confirmDel === a.id
                    ? <Button size="sm" variant="destructive" autoFocus disabled={pending} onBlur={() => setConfirmDel(null)} onClick={() => run(() => deleteAnnouncement(a.id), () => setConfirmDel(null))}><Trash2 aria-hidden /> Confirm delete</Button>
                    : <Button size="icon" variant="ghost" aria-label={`Delete ${a.title}`} onClick={() => setConfirmDel(a.id)}><Trash2 aria-hidden /></Button>)}
                </div>
              </div>
              {emailingId === a.id && (
                <div className="mt-4 space-y-3">
                  <AudiencePicker canAll={canEmailAll} segments={segments} value={mailTo} onChange={setMailTo} />
                  <Button size="sm" disabled={pending} onClick={() => run(() => emailAnnouncement(a.id, mailTo), () => setEmailingId(null))}><Send aria-hidden /> Queue email</Button>
                </div>
              )}
            </article>
          );
        })}
      </section>
    </>
  );
}
