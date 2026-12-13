"use client";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useRef, useState, useTransition } from "react";
import Image from "next/image";
import { CalendarPlus, ImageUp, Pencil, X } from "lucide-react";
import { toast } from "sonner";
import { deleteEvent, saveEvent } from "@/app/(admin)/admin/content/actions";
import { ActionButton } from "@/components/action-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { EventInput } from "@/lib/content";
import { dhakaToday, isoToEventWhen, slugify } from "@/lib/content-data";
import { formatEventRange } from "@/lib/event-format";
import { canOptimizeImage } from "@/lib/image-src";
import { uploadImage } from "@/lib/upload-image";
import { PhotoList, PhotoUploader, type AdminPhoto } from "@/components/admin/photo-manager";

export type AdminEvent = {
  id: string; slug: string; title: string; summary: string | null; description: string | null; starts_at: string; ends_at: string;
  location: string | null; online_url: string | null; registration_url: string | null; cover_image_url: string | null; all_day: boolean; status: "draft" | "published" | "cancelled";
};
const field = "w-full rounded-lg border border-input bg-background/60 px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/40";
const blank = (): EventInput => ({ title: "", slug: "", summary: "", description: "", starts_date: "", starts_time: "", ends_date: "", ends_time: "", location: "", online_url: "", registration_url: "", cover_image_url: "", status: "draft" });
const toInput = (e: AdminEvent): EventInput => ({
  title: e.title, slug: e.slug, summary: e.summary ?? "", description: e.description ?? "", ...isoToEventWhen(e.starts_at, e.ends_at, e.all_day),
  location: e.location ?? "", online_url: e.online_url ?? "", registration_url: e.registration_url ?? "", cover_image_url: e.cover_image_url ?? "", status: e.status,
});
const STATUS_STYLE = { draft: "secondary", published: "default", cancelled: "destructive" } as const;

export function EventEditor({ events, photos = [], canGallery = false }: { events: AdminEvent[]; photos?: AdminPhoto[]; canGallery?: boolean }) {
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
                <p className="text-xs text-muted-foreground">{formatEventRange(e.starts_at, e.ends_at, e.all_day)}{e.location && ` · ${e.location}`}</p>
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
      {editing && <EventDialog key={editing.id ?? "new"} id={editing.id} initial={editing.v} onClose={() => setEditing(null)}
        photos={canGallery && editing.id ? photos.filter((p) => p.event_id === editing.id) : null} canGallery={canGallery} />}
    </section>
  );
}

function EventDialog({ id, initial, onClose, photos, canGallery }: { id: string | null; initial: EventInput; onClose: () => void; photos: AdminPhoto[] | null; canGallery: boolean }) {
  const [v, setV] = useState(initial);
  const [slugTouched, setSlugTouched] = useState(!!id);
  // New events: a past date defaults to Published (it's a record of something that happened), until the status is picked by hand.
  const [statusTouched, setStatusTouched] = useState(!!id);
  const [uploading, setUploading] = useState(false);
  const [pending, start] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  const set = (k: keyof EventInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setV((s) => ({ ...s, [k]: e.target.value }));
  const isPast = !!v.starts_date && (v.ends_date || v.starts_date) < dhakaToday();
  const save = (status: EventInput["status"]) => {
    if (formRef.current && !formRef.current.reportValidity()) return;
    start(async () => {
      const r = await saveEvent(id, { ...v, status });
      if (r.ok) { toast.success(r.message); onClose(); } else toast.error(r.message);
    });
  };
  const wasLive = !!id && initial.status !== "draft";
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            {id ? "Edit event" : "New event"}
            <Badge variant={STATUS_STYLE[v.status]} className="capitalize" data-testid="ev-status-badge">{v.status}</Badge>
          </DialogTitle>
          <DialogDescription>
            Drafts are only visible here; published events appear on the website. Dates and times are Dhaka time; the time is optional.
          </DialogDescription>
        </DialogHeader>
        <form ref={formRef} className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save(v.status); }}>
          <div className="space-y-1.5 sm:col-span-2"><label htmlFor="ev-title" className="text-sm font-medium">Title</label>
            <input id="ev-title" className={field} value={v.title} maxLength={160} required
              onChange={(e) => setV((s) => ({ ...s, title: e.target.value, slug: slugTouched ? s.slug : slugify(e.target.value) }))} /></div>
          <div className="space-y-1.5 sm:col-span-2"><label htmlFor="ev-slug" className="text-sm font-medium">URL slug</label>
            <input id="ev-slug" className={field} value={v.slug} maxLength={80} required onChange={(e) => { setSlugTouched(true); setV((s) => ({ ...s, slug: slugify(e.target.value) || e.target.value })); }} />
            <p className="text-xs text-muted-foreground">/events/{v.slug || "…"}</p></div>
          <div className="space-y-1.5"><label htmlFor="ev-start-date" className="text-sm font-medium">Date</label>
            <input id="ev-start-date" type="date" className={field} value={v.starts_date} required
              onChange={(e) => {
                const d = e.target.value;
                setV((s) => ({ ...s, starts_date: d, ends_date: s.ends_date && s.ends_date < d ? "" : s.ends_date,
                  status: statusTouched ? s.status : d && d < dhakaToday() ? "published" : "draft" }));
              }} /></div>
          <div className="space-y-1.5"><label htmlFor="ev-start-time" className="text-sm font-medium">Start time <span className="font-normal text-muted-foreground">(optional)</span></label>
            <input id="ev-start-time" type="time" className={field} value={v.starts_time}
              onChange={(e) => setV((s) => ({ ...s, starts_time: e.target.value, ends_time: e.target.value ? s.ends_time : "" }))} /></div>
          <div className="space-y-1.5"><label htmlFor="ev-end-date" className="text-sm font-medium">End date <span className="font-normal text-muted-foreground">(optional, multi-day)</span></label>
            <input id="ev-end-date" type="date" className={field} value={v.ends_date} min={v.starts_date || undefined} onChange={set("ends_date")} /></div>
          <div className="space-y-1.5"><label htmlFor="ev-end-time" className="text-sm font-medium">End time <span className="font-normal text-muted-foreground">(optional)</span></label>
            <input id="ev-end-time" type="time" className={field} value={v.ends_time} disabled={!v.starts_time} onChange={set("ends_time")} /></div>
          <p className="-mt-2 text-xs text-muted-foreground sm:col-span-2">
            {v.starts_time ? "Shown with times." : "No start time: an all-day event, shown with the date only."}
          </p>
          {wasLive && (
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input id="ev-cancelled" type="checkbox" className="size-4 accent-destructive" checked={v.status === "cancelled"}
                onChange={(e) => { setStatusTouched(true); setV((s) => ({ ...s, status: e.target.checked ? "cancelled" : "published" })); }} />
              Cancelled <span className="text-muted-foreground">(stays listed, marked as cancelled)</span>
            </label>
          )}
          <div className="space-y-1.5 sm:col-span-2"><label htmlFor="ev-sum" className="text-sm font-medium">Summary <span className="font-normal text-muted-foreground">(one line for cards)</span></label>
            <input id="ev-sum" className={field} value={v.summary} maxLength={300} onChange={set("summary")} /></div>
          <div className="space-y-1.5 sm:col-span-2"><label htmlFor="ev-desc" className="text-sm font-medium">Description</label>
            <textarea id="ev-desc" rows={5} className={field} value={v.description} maxLength={10000} onChange={set("description")} /></div>
          <div className="space-y-1.5"><label htmlFor="ev-loc" className="text-sm font-medium">Location</label>
            <input id="ev-loc" className={field} value={v.location} maxLength={200} onChange={set("location")} placeholder="DIU Smart City, Room 712" /></div>
          <div className="space-y-1.5"><label htmlFor="ev-online" className="text-sm font-medium">Online link</label>
            <input id="ev-online" type="url" className={field} value={v.online_url} onChange={set("online_url")} placeholder="https://" /></div>
          <div className="space-y-1.5 sm:col-span-2"><label htmlFor="ev-reg" className="text-sm font-medium">Registration / website link <span className="font-normal text-muted-foreground">(optional; &ldquo;Register&rdquo; before the event, &ldquo;Event website&rdquo; after)</span></label>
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
          {!id && isPast && !statusTouched && (
            <p className="text-sm text-muted-foreground sm:col-span-2">This date has passed, so the event will be published under Past events. Use &ldquo;Save as draft&rdquo; to keep it hidden.</p>
          )}
          <div className="flex flex-wrap justify-end gap-2 sm:col-span-2">
            {/* Enter in a field saves with the status shown in the header (the default). */}
            <button type="submit" className="sr-only" tabIndex={-1} aria-hidden />
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="button" variant="outline" disabled={uploading} loading={pending && v.status === "draft"}
              onClick={() => { setStatusTouched(true); setV((s) => ({ ...s, status: "draft" })); save("draft"); }}>
              {wasLive ? "Unpublish (draft)" : "Save as draft"}
            </Button>
            <Button type="button" disabled={uploading} loading={pending && v.status !== "draft"}
              onClick={() => { const st = v.status === "cancelled" ? "cancelled" : "published"; setStatusTouched(true); setV((s) => ({ ...s, status: st })); save(st); }}>
              {wasLive ? "Save changes" : "Publish"}
            </Button>
          </div>
        </form>
        <section aria-labelledby="ev-photos-h" className="space-y-3 border-t pt-4" data-testid="event-photos-admin">
          <div>
            <h3 id="ev-photos-h" className="font-semibold">Event photos</h3>
            <p className="text-xs text-muted-foreground">
              Shown on the event page and in this event&apos;s block on /gallery (only once the event is published). Each photo&apos;s date defaults to the event date.
            </p>
          </div>
          {!canGallery ? (
            <p className="text-sm text-muted-foreground">Adding photos needs the gallery permission (gallery.manage).</p>
          ) : !id || !photos ? (
            <p className="text-sm text-muted-foreground">Save the event first, then open it again to add photos.</p>
          ) : (
            <>
              <PhotoUploader target={{ kind: "event", id }} folder={`events/${initial.slug || "event"}`} />
              <PhotoList photos={photos} target={{ kind: "event", id }} />
            </>
          )}
        </section>
      </DialogContent>
    </Dialog>
  );
}
