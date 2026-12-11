"use client";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useState, useTransition } from "react";
import Image from "next/image";
import { CalendarPlus, ImageUp, Pencil, X } from "lucide-react";
import { toast } from "sonner";
import { deleteEvent, saveEvent } from "@/app/(admin)/admin/content/actions";
import { ActionButton } from "@/components/action-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { EventInput } from "@/lib/content";
import { isoToDhakaInput, slugify } from "@/lib/content-data";
import { formatEventRange } from "@/lib/event-format";
import { canOptimizeImage } from "@/lib/image-src";
import { uploadImage } from "@/lib/upload-image";

export type AdminEvent = {
  id: string; slug: string; title: string; summary: string | null; description: string | null; starts_at: string; ends_at: string;
  location: string | null; online_url: string | null; registration_url: string | null; cover_image_url: string | null; status: "draft" | "published" | "cancelled";
};
const field = "w-full rounded-lg border border-input bg-background/60 px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/40";
const blank = (): EventInput => ({ title: "", slug: "", summary: "", description: "", starts_local: "", ends_local: "", location: "", online_url: "", registration_url: "", cover_image_url: "", status: "draft" });
const toInput = (e: AdminEvent): EventInput => ({
  title: e.title, slug: e.slug, summary: e.summary ?? "", description: e.description ?? "", starts_local: isoToDhakaInput(e.starts_at), ends_local: isoToDhakaInput(e.ends_at),
  location: e.location ?? "", online_url: e.online_url ?? "", registration_url: e.registration_url ?? "", cover_image_url: e.cover_image_url ?? "", status: e.status,
});
const STATUS_STYLE = { draft: "secondary", published: "default", cancelled: "destructive" } as const;

export function EventEditor({ events }: { events: AdminEvent[] }) {
  const [editing, setEditing] = useState<{ id: string | null; v: EventInput } | null>(null);
  return (
    <section className="space-y-4" aria-label="Events">
      <div className="flex justify-end"><Button onClick={() => setEditing({ id: null, v: blank() })}><CalendarPlus aria-hidden /> New event</Button></div>
      {events.length === 0 ? <p className="glass rounded-2xl p-10 text-center text-muted-foreground">No events yet.</p> : (
        <ul className="glass divide-y divide-border/60 rounded-2xl">
          {events.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-3 p-4">
              <div className="relative size-14 shrink-0 overflow-hidden rounded-lg bg-muted">
                {e.cover_image_url && <Image src={e.cover_image_url} alt="" fill sizes="56px" className="object-cover" unoptimized={!canOptimizeImage(e.cover_image_url)} />}
              </div>
              <div className="min-w-48 flex-1">
                <p className="font-medium">{e.title}</p>
                <p className="text-xs text-muted-foreground">{formatEventRange(e.starts_at, e.ends_at)}{e.location && ` · ${e.location}`}</p>
              </div>
              <Badge variant={STATUS_STYLE[e.status]} className="capitalize">{e.status}</Badge>
              <div className="flex gap-1">
                <Button size="sm" variant="outline" onClick={() => setEditing({ id: e.id, v: toInput(e) })}><Pencil aria-hidden /> Edit</Button>
                <ActionButton action={deleteEvent.bind(null, e.id)} confirm="Confirm delete" variant="ghost" aria-label={`Delete ${e.title}`}>Delete</ActionButton>
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && <EventDialog key={editing.id ?? "new"} id={editing.id} initial={editing.v} onClose={() => setEditing(null)} />}
    </section>
  );
}

function EventDialog({ id, initial, onClose }: { id: string | null; initial: EventInput; onClose: () => void }) {
  const [v, setV] = useState(initial);
  const [slugTouched, setSlugTouched] = useState(!!id);
  const [uploading, setUploading] = useState(false);
  const [pending, start] = useTransition();
  const set = (k: keyof EventInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setV((s) => ({ ...s, [k]: e.target.value }));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{id ? "Edit event" : "New event"}</DialogTitle>
          <DialogDescription>Times are Dhaka time. Drafts are only visible here.</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await saveEvent(id, v);
            if (r.ok) { toast.success(r.message); onClose(); } else toast.error(r.message);
          });
        }}>
          <div className="space-y-1.5 sm:col-span-2"><label htmlFor="ev-title" className="text-sm font-medium">Title</label>
            <input id="ev-title" className={field} value={v.title} maxLength={160} required
              onChange={(e) => setV((s) => ({ ...s, title: e.target.value, slug: slugTouched ? s.slug : slugify(e.target.value) }))} /></div>
          <div className="space-y-1.5"><label htmlFor="ev-slug" className="text-sm font-medium">URL slug</label>
            <input id="ev-slug" className={field} value={v.slug} maxLength={80} required onChange={(e) => { setSlugTouched(true); setV((s) => ({ ...s, slug: slugify(e.target.value) || e.target.value })); }} />
            <p className="text-xs text-muted-foreground">/events/{v.slug || "…"}</p></div>
          <div className="space-y-1.5"><label htmlFor="ev-status" className="text-sm font-medium">Status</label>
            <select id="ev-status" className={field} value={v.status} onChange={set("status")}>
              <option value="draft">Draft (hidden)</option><option value="published">Published</option><option value="cancelled">Cancelled (still listed)</option>
            </select></div>
          <div className="space-y-1.5"><label htmlFor="ev-start" className="text-sm font-medium">Starts</label>
            <input id="ev-start" type="datetime-local" className={field} value={v.starts_local} required onChange={(e) => setV((s) => ({ ...s, starts_local: e.target.value, ends_local: s.ends_local || e.target.value }))} /></div>
          <div className="space-y-1.5"><label htmlFor="ev-end" className="text-sm font-medium">Ends</label>
            <input id="ev-end" type="datetime-local" className={field} value={v.ends_local} min={v.starts_local} required onChange={set("ends_local")} /></div>
          <div className="space-y-1.5 sm:col-span-2"><label htmlFor="ev-sum" className="text-sm font-medium">Summary <span className="font-normal text-muted-foreground">(one line for cards)</span></label>
            <input id="ev-sum" className={field} value={v.summary} maxLength={300} onChange={set("summary")} /></div>
          <div className="space-y-1.5 sm:col-span-2"><label htmlFor="ev-desc" className="text-sm font-medium">Description</label>
            <textarea id="ev-desc" rows={5} className={field} value={v.description} maxLength={10000} onChange={set("description")} /></div>
          <div className="space-y-1.5"><label htmlFor="ev-loc" className="text-sm font-medium">Location</label>
            <input id="ev-loc" className={field} value={v.location} maxLength={200} onChange={set("location")} placeholder="DIU Smart City, Room 712" /></div>
          <div className="space-y-1.5"><label htmlFor="ev-online" className="text-sm font-medium">Online link</label>
            <input id="ev-online" type="url" className={field} value={v.online_url} onChange={set("online_url")} placeholder="https://" /></div>
          <div className="space-y-1.5 sm:col-span-2"><label htmlFor="ev-reg" className="text-sm font-medium">Registration link</label>
            <input id="ev-reg" type="url" className={field} value={v.registration_url} onChange={set("registration_url")} placeholder="https://" /></div>
          <div className="space-y-1.5 sm:col-span-2">
            <span className="text-sm font-medium">Cover image</span>
            <div className="flex flex-wrap items-center gap-3">
              {v.cover_image_url && (
                <div className="relative h-20 w-36 overflow-hidden rounded-lg bg-muted">
                  <Image src={v.cover_image_url} alt="Cover preview" fill sizes="144px" className="object-cover" unoptimized={!canOptimizeImage(v.cover_image_url)} />
                </div>
              )}
              <label className={cn(buttonVariants({ variant: "secondary" }), "cursor-pointer")}>
                <ImageUp className="size-4" aria-hidden /> {uploading ? "Uploading…" : v.cover_image_url ? "Replace" : "Upload"}
                <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="sr-only" data-testid="cover-input" disabled={uploading}
                  onChange={async (e) => {
                    const f = e.target.files?.[0]; e.target.value = "";
                    if (!f) return;
                    setUploading(true);
                    try { const up = await uploadImage(f, "event-covers", v.slug || "event", 1600); setV((s) => ({ ...s, cover_image_url: up.url })); }
                    catch (err) { toast.error(err instanceof Error ? err.message : "Upload failed."); }
                    finally { setUploading(false); }
                  }} />
              </label>
              {v.cover_image_url && <Button type="button" size="sm" variant="ghost" onClick={() => setV((s) => ({ ...s, cover_image_url: "" }))}><X aria-hidden /> Remove</Button>}
            </div>
          </div>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={pending || uploading}>{id ? "Save" : "Create event"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
