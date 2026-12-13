"use client";

import Image from "next/image";
import { useEffect, useState, useTransition } from "react";
import { ArrowLeft, ArrowRight, ImagePlus, Save, Star, StarOff } from "lucide-react";
import { toast } from "sonner";
import { addPhotos, deletePhoto, reorderPhotos, setFeatured, updatePhoto, type PhotoTarget } from "@/app/(admin)/admin/content/actions";
import { ActionButton } from "@/components/action-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { canOptimizeImage } from "@/lib/image-src";
import { cn } from "@/lib/utils";
import { altFromName, uploadImage } from "@/lib/upload-image";

export type AdminPhoto = {
  id: string; image_url: string; alt: string; caption: string | null; sort_order: number;
  taken_on: string; featured_order: number | null; event_id?: string | null; album_id?: string | null;
};
const field = "w-full rounded-lg border border-input bg-background/60 px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/40";
const ACCEPT = "image/jpeg,image/png,image/webp,image/avif";

/** Drop zone + file picker: resizes in the browser, uploads to the gallery bucket, then adds the rows to `target`. */
export function PhotoUploader({ target, folder, hint }: { target: PhotoTarget; folder: string; hint?: string }) {
  const [progress, setProgress] = useState<string | null>(null);
  const [over, setOver] = useState(false);

  const upload = async (files: File[]) => {
    const list = files.filter((f) => f.type.startsWith("image/")).slice(0, 30);
    if (!list.length) return void toast.error("Drop image files (JPEG, PNG, WebP or AVIF).");
    const done: { image_url: string; width: number; height: number; alt: string; caption: null }[] = [];
    for (const [i, f] of list.entries()) {
      setProgress(`Uploading ${i + 1} of ${list.length}…`);
      try { const up = await uploadImage(f, "gallery", folder, 2400); done.push({ image_url: up.url, width: up.width, height: up.height, alt: altFromName(f.name), caption: null }); }
      catch (e) { toast.error(e instanceof Error ? e.message : `Couldn't upload ${f.name}`); }
    }
    setProgress(null);
    if (!done.length) return;
    const r = await addPhotos(target, done);
    if (r.ok) toast.success(`${r.message} Edit the alt text so screen readers can describe them.`); else toast.error(r.message);
  };

  return (
    <label
      data-testid="photo-drop"
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (!progress) void upload([...e.dataTransfer.files]); }}
      className={cn(
        "flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-border px-4 py-6 text-center text-sm transition-colors hover:border-brand-blue/50",
        over && "border-brand-blue bg-brand-blue/5",
        progress && "cursor-wait opacity-80",
      )}
    >
      <ImagePlus className="size-6 text-brand-blue" aria-hidden />
      <span className="font-medium">{progress ?? "Drop photos here or click to choose"}</span>
      <span className="text-xs text-muted-foreground">{hint ?? "Up to 30 at a time; resized to 2400 px."}</span>
      <input type="file" multiple accept={ACCEPT} className="sr-only" data-testid="photo-input" disabled={!!progress}
        onChange={(e) => { const f = e.target.files; if (f?.length) void upload([...f]); e.target.value = ""; }} />
    </label>
  );
}

/**
 * Editable photo list: drag (or the arrows) to reorder + Save order, alt text, caption,
 * date taken, Featured on/off, delete. `target` scopes the order (featured_order for Featured).
 */
export function PhotoList({ photos, target, coverLabel }: { photos: AdminPhoto[]; target: PhotoTarget; coverLabel?: string }) {
  const [order, setOrder] = useState(photos);
  const [drag, setDrag] = useState<number | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => setOrder(photos), [photos]);
  const dirty = order.map((p) => p.id).join() !== photos.map((p) => p.id).join();
  const moveTo = (from: number, to: number) => setOrder((o) => { const n = [...o]; const [x] = n.splice(from, 1); n.splice(to, 0, x!); return n; });

  if (order.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">No photos yet.</p>;
  return (
    <div className="space-y-3">
      <div className="flex min-h-9 flex-wrap items-center gap-3">
        <p className="text-xs text-muted-foreground">
          {target.kind === "featured" ? "Drag to set the order on /gallery." : "Shown newest date first; drag to order photos that share a date."}
        </p>
        {dirty && (
          <Button size="sm" loading={pending} onClick={() => start(async () => {
            const r = await reorderPhotos(target, order.map((p) => p.id));
            if (r.ok) toast.success(r.message); else toast.error(r.message);
          })}><Save aria-hidden /> Save order</Button>
        )}
      </div>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {order.map((p, i) => (
          <PhotoItem key={p.id} p={p} label={i === 0 ? coverLabel : undefined} first={i === 0} last={i === order.length - 1}
            onMove={(d) => moveTo(i, i + d)} dragging={drag === i}
            dragProps={{
              draggable: true,
              onDragStart: (e) => { setDrag(i); e.dataTransfer.effectAllowed = "move"; },
              onDragOver: (e) => { if (drag !== null) e.preventDefault(); },
              onDrop: (e) => { e.preventDefault(); if (drag !== null && drag !== i) moveTo(drag, i); setDrag(null); },
              onDragEnd: () => setDrag(null),
            }} />
        ))}
      </ul>
    </div>
  );
}

function PhotoItem({ p, label, first, last, onMove, dragging, dragProps }: {
  p: AdminPhoto; label?: string; first: boolean; last: boolean; onMove: (d: -1 | 1) => void; dragging: boolean;
  dragProps: React.LiHTMLAttributes<HTMLLIElement>;
}) {
  const [alt, setAlt] = useState(p.alt);
  const [caption, setCaption] = useState(p.caption ?? "");
  const [takenOn, setTakenOn] = useState(p.taken_on.slice(0, 10));
  const [pending, start] = useTransition();
  const changed = alt !== p.alt || caption !== (p.caption ?? "") || takenOn !== p.taken_on.slice(0, 10);
  const featured = p.featured_order !== null;
  return (
    <li {...dragProps} className={cn("overflow-hidden rounded-xl border border-border/60 bg-background/40", dragging && "opacity-50")} data-testid="photo-item">
      <div className="relative aspect-[4/3] cursor-grab bg-muted active:cursor-grabbing">
        <Image src={p.image_url} alt={p.alt} fill sizes="(min-width: 1280px) 300px, 50vw" className="pointer-events-none object-cover" unoptimized={!canOptimizeImage(p.image_url)} />
        {label && <Badge className="absolute top-2 left-2">{label}</Badge>}
        {featured && <Badge variant="secondary" className="absolute top-2 right-2"><Star aria-hidden /> Featured</Badge>}
      </div>
      <div className="space-y-2 p-3">
        <input aria-label="Alt text" className={field} value={alt} maxLength={300} onChange={(e) => setAlt(e.target.value)} />
        <input aria-label="Caption" placeholder="Caption (optional)" className={field} value={caption} maxLength={300} onChange={(e) => setCaption(e.target.value)} />
        <label className="block space-y-1 text-xs text-muted-foreground">
          <span>Taken on</span>
          <input aria-label="Taken on" type="date" className={cn(field, "min-w-0 py-1.5")} value={takenOn} required onChange={(e) => setTakenOn(e.target.value)} />
        </label>
        <div className="flex flex-wrap items-center gap-1">
          <Button size="icon" variant="ghost" aria-label="Move earlier" disabled={first} onClick={() => onMove(-1)}><ArrowLeft aria-hidden /></Button>
          <Button size="icon" variant="ghost" aria-label="Move later" disabled={last} onClick={() => onMove(1)}><ArrowRight aria-hidden /></Button>
          <Button size="icon" variant="ghost" aria-label={featured ? "Remove from Featured" : "Add to Featured"} title={featured ? "Remove from Featured" : "Add to Featured"}
            onClick={() => start(async () => { const r = await setFeatured(p.id, !featured); if (r.ok) toast.success(r.message); else toast.error(r.message); })}>
            {featured ? <StarOff aria-hidden /> : <Star aria-hidden />}
          </Button>
          {changed && <Button size="sm" loading={pending} onClick={() => start(async () => {
            const r = await updatePhoto(p.id, { alt, caption, taken_on: takenOn });
            if (r.ok) toast.success(r.message); else toast.error(r.message);
          })}>Save</Button>}
          <span className="ml-auto"><ActionButton action={deletePhoto.bind(null, p.id)} confirm="Confirm" variant="ghost">Delete</ActionButton></span>
        </div>
      </div>
    </li>
  );
}
