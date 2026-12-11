"use client";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useEffect, useState, useTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, ArrowRight, FolderPlus, ImagePlus, Pencil, Save } from "lucide-react";
import { toast } from "sonner";
import { addPhotos, deleteAlbum, deletePhoto, reorderPhotos, saveAlbum, updatePhoto } from "@/app/(admin)/admin/content/actions";
import { ActionButton } from "@/components/action-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { AlbumInput } from "@/lib/content";
import { slugify } from "@/lib/content-data";
import { canOptimizeImage } from "@/lib/image-src";
import { altFromName, uploadImage } from "@/lib/upload-image";

export type AdminAlbum = { id: string; slug: string; title: string; description: string | null; event_id: string | null; taken_on: string | null; status: "draft" | "published"; photo_count: number };
export type AdminPhoto = { id: string; image_url: string; alt: string; caption: string | null; sort_order: number };
const field = "w-full rounded-lg border border-input bg-background/60 px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/40";

export function GalleryManager({ albums, selected, photos, events }: {
  albums: AdminAlbum[]; selected: AdminAlbum | null; photos: AdminPhoto[]; events: { id: string; title: string }[];
}) {
  const [creating, setCreating] = useState(false);
  return (
    <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
      <aside className="glass h-fit space-y-3 rounded-2xl p-4" aria-label="Albums">
        <Button className="w-full" onClick={() => setCreating(true)}><FolderPlus aria-hidden /> New album</Button>
        <ul className="space-y-1">
          {albums.map((a) => (
            <li key={a.id}>
              <Link href={`/admin/content?tab=gallery&album=${a.id}`} aria-current={selected?.id === a.id ? "page" : undefined}
                className="flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm hover:bg-accent aria-[current=page]:bg-brand-green/15 aria-[current=page]:font-medium">
                <span className="truncate">{a.title}</span>
                <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">{a.status === "draft" && <Badge variant="secondary">Draft</Badge>}{a.photo_count}</span>
              </Link>
            </li>
          ))}
          {albums.length === 0 && <li className="px-3 py-2 text-sm text-muted-foreground">No albums yet.</li>}
        </ul>
      </aside>
      <div className="space-y-6">
        {creating ? <AlbumForm key="new" album={null} events={events} onDone={() => setCreating(false)} />
          : selected ? <AlbumPanel key={selected.id} album={selected} photos={photos} events={events} />
          : <p className="glass rounded-2xl p-10 text-center text-muted-foreground">Pick an album or create one.</p>}
      </div>
    </div>
  );
}

function AlbumForm({ album, events, onDone }: { album: AdminAlbum | null; events: { id: string; title: string }[]; onDone: (id?: string) => void }) {
  const [v, setV] = useState<AlbumInput>({ title: album?.title ?? "", slug: album?.slug ?? "", description: album?.description ?? "", event_id: album?.event_id ?? "", taken_on: album?.taken_on ?? "", status: album?.status ?? "draft" });
  const [slugTouched, setSlugTouched] = useState(!!album);
  const [pending, start] = useTransition();
  return (
    <form className="glass grid gap-4 rounded-2xl p-4 sm:grid-cols-2 sm:p-6" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        const r = await saveAlbum(album?.id ?? null, v);
        if (!r.ok) return void toast.error(r.message);
        toast.success(r.message);
        if (!album && r.id) window.location.assign(`/admin/content?tab=gallery&album=${r.id}`); else onDone();
      });
    }}>
      <h2 className="text-lg font-semibold sm:col-span-2">{album ? "Album details" : "New album"}</h2>
      <div className="space-y-1.5"><label htmlFor="al-title" className="text-sm font-medium">Title</label>
        <input id="al-title" className={field} value={v.title} maxLength={160} required onChange={(e) => setV((s) => ({ ...s, title: e.target.value, slug: slugTouched ? s.slug : slugify(e.target.value) }))} /></div>
      <div className="space-y-1.5"><label htmlFor="al-slug" className="text-sm font-medium">URL slug</label>
        <input id="al-slug" className={field} value={v.slug} maxLength={80} required onChange={(e) => { setSlugTouched(true); setV((s) => ({ ...s, slug: e.target.value.toLowerCase() })); }} /></div>
      <div className="space-y-1.5"><label htmlFor="al-event" className="text-sm font-medium">Event <span className="font-normal text-muted-foreground">(optional)</span></label>
        <select id="al-event" className={field} value={v.event_id} onChange={(e) => setV((s) => ({ ...s, event_id: e.target.value }))}>
          <option value="">None</option>{events.map((ev) => <option key={ev.id} value={ev.id}>{ev.title}</option>)}
        </select></div>
      <div className="space-y-1.5"><label htmlFor="al-date" className="text-sm font-medium">Taken on</label>
        <input id="al-date" type="date" className={field} value={v.taken_on} onChange={(e) => setV((s) => ({ ...s, taken_on: e.target.value }))} /></div>
      <div className="space-y-1.5 sm:col-span-2"><label htmlFor="al-desc" className="text-sm font-medium">Description</label>
        <textarea id="al-desc" rows={2} className={field} value={v.description} maxLength={2000} onChange={(e) => setV((s) => ({ ...s, description: e.target.value }))} /></div>
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" className="accent-brand-green" checked={v.status === "published"} onChange={(e) => setV((s) => ({ ...s, status: e.target.checked ? "published" : "draft" }))} />
        Published (visible on /gallery and the home page)
      </label>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" disabled={pending}><Save aria-hidden /> {album ? "Save" : "Create album"}</Button>
        <Button type="button" variant="ghost" onClick={() => onDone()}>Cancel</Button>
      </div>
    </form>
  );
}

function AlbumPanel({ album, photos, events }: { album: AdminAlbum; photos: AdminPhoto[]; events: { id: string; title: string }[] }) {
  const [editing, setEditing] = useState(false);
  const [order, setOrder] = useState(photos);
  const [progress, setProgress] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => setOrder(photos), [photos]);
  const dirty = order.map((p) => p.id).join() !== photos.map((p) => p.id).join();
  const move = (i: number, d: -1 | 1) => setOrder((o) => { const n = [...o]; [n[i], n[i + d]] = [n[i + d], n[i]]; return n; });

  const upload = async (files: FileList) => {
    const list = [...files].slice(0, 30);
    const done: { image_url: string; width: number; height: number; alt: string; caption: null }[] = [];
    for (const [i, f] of list.entries()) {
      setProgress(`Uploading ${i + 1} of ${list.length}…`);
      try { const up = await uploadImage(f, "gallery", album.slug, 2400); done.push({ image_url: up.url, width: up.width, height: up.height, alt: altFromName(f.name), caption: null }); }
      catch (e) { toast.error(e instanceof Error ? e.message : `Couldn't upload ${f.name}`); }
    }
    setProgress(null);
    if (!done.length) return;
    const r = await addPhotos(album.id, done);
    if (r.ok) toast.success(`${r.message} Edit the alt text so screen readers can describe them.`); else toast.error(r.message);
  };

  return (
    <>
      {editing ? <AlbumForm album={album} events={events} onDone={() => setEditing(false)} /> : (
        <header className="glass flex flex-wrap items-center gap-3 rounded-2xl p-4 sm:p-6">
          <div className="min-w-48 flex-1">
            <h2 className="text-xl font-semibold">{album.title}</h2>
            <p className="text-sm text-muted-foreground">{album.photo_count} photos · {album.status === "published" ? <Link className="text-brand-blue underline" href={`/gallery/${album.slug}`}>/gallery/{album.slug}</Link> : "Draft"}</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}><Pencil aria-hidden /> Details</Button>
          <ActionButton action={deleteAlbum.bind(null, album.id)} confirm="Delete album and photos?" variant="ghost">Delete album</ActionButton>
        </header>
      )}
      <section className="glass space-y-4 rounded-2xl p-4 sm:p-6" aria-label="Photos">
        <div className="flex flex-wrap items-center gap-3">
          <label className={cn(buttonVariants(), "cursor-pointer")}>
            <ImagePlus className="size-4" aria-hidden /> {progress ?? "Upload photos"}
            <input type="file" multiple accept="image/jpeg,image/png,image/webp,image/avif" className="sr-only" data-testid="photo-input" disabled={!!progress}
              onChange={(e) => { const f = e.target.files; if (f?.length) void upload(f); e.target.value = ""; }} />
          </label>
          <p className="text-xs text-muted-foreground">Up to 30 at a time; resized to 2400 px. The first photo is the album cover.</p>
          {dirty && <Button size="sm" disabled={pending} onClick={() => start(async () => { const r = await reorderPhotos(album.id, order.map((p) => p.id)); if (r.ok) toast.success(r.message); else toast.error(r.message); })}><Save aria-hidden /> Save order</Button>}
        </div>
        {order.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">No photos yet.</p> : (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {order.map((p, i) => <PhotoItem key={p.id} p={p} first={i === 0} last={i === order.length - 1} onMove={(d) => move(i, d)} />)}
          </ul>
        )}
      </section>
    </>
  );
}

function PhotoItem({ p, first, last, onMove }: { p: AdminPhoto; first: boolean; last: boolean; onMove: (d: -1 | 1) => void }) {
  const [alt, setAlt] = useState(p.alt);
  const [caption, setCaption] = useState(p.caption ?? "");
  const [pending, start] = useTransition();
  const changed = alt !== p.alt || caption !== (p.caption ?? "");
  return (
    <li className="overflow-hidden rounded-xl border border-border/60 bg-background/40" data-testid="photo-item">
      <div className="relative aspect-[4/3] bg-muted">
        <Image src={p.image_url} alt={p.alt} fill sizes="(min-width: 1280px) 300px, 50vw" className="object-cover" unoptimized={!canOptimizeImage(p.image_url)} />
        {first && <Badge className="absolute top-2 left-2">Cover</Badge>}
      </div>
      <div className="space-y-2 p-3">
        <input aria-label="Alt text" className={field} value={alt} maxLength={300} onChange={(e) => setAlt(e.target.value)} />
        <input aria-label="Caption" placeholder="Caption (optional)" className={field} value={caption} maxLength={300} onChange={(e) => setCaption(e.target.value)} />
        <div className="flex items-center gap-1">
          <Button size="icon" variant="ghost" aria-label="Move earlier" disabled={first} onClick={() => onMove(-1)}><ArrowLeft aria-hidden /></Button>
          <Button size="icon" variant="ghost" aria-label="Move later" disabled={last} onClick={() => onMove(1)}><ArrowRight aria-hidden /></Button>
          {changed && <Button size="sm" disabled={pending} onClick={() => start(async () => { const r = await updatePhoto(p.id, { alt, caption }); if (r.ok) toast.success(r.message); else toast.error(r.message); })}>Save</Button>}
          <span className="ml-auto"><ActionButton action={deletePhoto.bind(null, p.id)} confirm="Confirm" variant="ghost">Delete</ActionButton></span>
        </div>
      </div>
    </li>
  );
}
