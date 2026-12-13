"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { FolderPlus, Images, Pencil, Save, Star } from "lucide-react";
import { toast } from "sonner";
import { deleteAlbum, saveAlbum } from "@/app/(admin)/admin/content/actions";
import { PhotoList, PhotoUploader, type AdminPhoto } from "@/components/admin/photo-manager";
import { ActionButton } from "@/components/action-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { AlbumInput } from "@/lib/content";
import { slugify } from "@/lib/content-data";

export type AdminAlbum = { id: string; slug: string; title: string; description: string | null; event_id: string | null; taken_on: string | null; status: "draft" | "published"; photo_count: number };
const field = "w-full rounded-lg border border-input bg-background/60 px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/40";

export type { AdminPhoto };
export type GalleryView = "featured" | "general" | "album" | null;

export function GalleryManager({ albums, view, selected, photos, events }: {
  albums: AdminAlbum[]; view: GalleryView; selected: AdminAlbum | null; photos: AdminPhoto[]; events: { id: string; title: string }[];
}) {
  const [creating, setCreating] = useState(false);
  return (
    <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
      <aside className="glass h-fit space-y-3 rounded-2xl p-4" aria-label="Albums">
        <Button className="w-full" onClick={() => setCreating(true)}><FolderPlus aria-hidden /> New album</Button>
        <ul className="space-y-1 border-b border-border/60 pb-3">
          {(["featured", "general"] as const).map((v) => (
            <li key={v}>
              <Link href={`/admin/content?tab=gallery&view=${v}`} aria-current={view === v ? "page" : undefined}
                className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-accent aria-[current=page]:bg-brand-green/15 aria-[current=page]:font-medium">
                {v === "featured" ? <><Star className="size-4" aria-hidden /> Featured</> : <><Images className="size-4" aria-hidden /> General photos</>}
              </Link>
            </li>
          ))}
        </ul>
        <p className="px-3 text-xs font-medium tracking-wider text-muted-foreground uppercase">Albums</p>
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
          : view === "featured" || view === "general" ? <LooseList key={view} view={view} photos={photos} />
          : selected ? <AlbumPanel key={selected.id} album={selected} photos={photos} events={events} />
          : <p className="glass rounded-2xl p-10 text-center text-muted-foreground">Pick Featured, General photos or an album. Event photos are added in the event form (Events tab).</p>}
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
  return (
    <>
      {editing ? <AlbumForm album={album} events={events} onDone={() => setEditing(false)} /> : (
        <header className="glass flex flex-wrap items-center gap-3 rounded-2xl p-4 sm:p-6">
          <div className="min-w-48 flex-1">
            <h2 className="text-xl font-semibold">{album.title}</h2>
            <p className="text-sm text-muted-foreground">{album.photo_count} photos · {album.status === "published" ? <Link className="text-brand-blue underline" href={`/gallery/${album.slug}`}>/gallery/{album.slug}</Link> : "Draft"}</p>
            {album.event_id && <p className="text-xs text-muted-foreground">Linked to an event: its photos show on the event page and in that event&apos;s gallery block.</p>}
          </div>
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}><Pencil aria-hidden /> Details</Button>
          <ActionButton action={deleteAlbum.bind(null, album.id)} confirm="Delete album and photos?" variant="ghost">Delete album</ActionButton>
        </header>
      )}
      <section className="glass space-y-4 rounded-2xl p-4 sm:p-6" aria-label="Photos">
        <PhotoUploader target={{ kind: "album", id: album.id }} folder={album.slug} />
        <PhotoList photos={photos} target={{ kind: "album", id: album.id }} />
      </section>
    </>
  );
}

/** Featured (/gallery top section) or General (photos with no event or album). */
export function LooseList({ view, photos }: { view: "featured" | "general"; photos: AdminPhoto[] }) {
  const featured = view === "featured";
  return (
    <section className="glass space-y-4 rounded-2xl p-4 sm:p-6" aria-label={featured ? "Featured photos" : "General photos"}>
      <header>
        <h2 className="text-xl font-semibold">{featured ? "Featured" : "General photos"}</h2>
        <p className="text-sm text-muted-foreground">
          {featured
            ? "The top of /gallery (first 12, in this order). Upload new ones here, or star any photo in an event, album or General."
            : "Photos that don't belong to an event. They form the \u201cGeneral\u201d block on /gallery."}
        </p>
      </header>
      <PhotoUploader target={{ kind: view }} folder={view} hint={featured ? "Uploads go to General and are featured. Up to 30 at a time." : undefined} />
      <PhotoList photos={photos} target={{ kind: view }} />
    </section>
  );
}
