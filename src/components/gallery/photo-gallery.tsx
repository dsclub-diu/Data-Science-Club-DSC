"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import type { GalleryPhoto } from "@/lib/gallery";
import { canOptimizeImage } from "@/lib/image-src";
import { cn } from "@/lib/utils";

const HASH = /^#photo-(\d+)$/;

/** Is (x, y) on the visible pixels of an object-fit: contain image (not its letterbox)? */
function onContainedImage(img: HTMLImageElement, x: number, y: number) {
  const r = img.getBoundingClientRect();
  if (!img.naturalWidth || !img.naturalHeight) return true;
  const scale = Math.min(r.width / img.naturalWidth, r.height / img.naturalHeight);
  const w = img.naturalWidth * scale, h = img.naturalHeight * scale;
  const left = r.left + (r.width - w) / 2, top = r.top + (r.height - h) / 2;
  return x >= left && x <= left + w && y >= top && y <= top + h;
}
const GRID_SIZES = "(min-width: 1024px) 280px, (min-width: 640px) 33vw, 50vw";

/** Masonry grid of photos; clicking one opens a full-screen viewer (native <dialog>). */
/**
 * layout "masonry" (default): natural aspect ratios in columns.
 * layout "featured": square grid, the first photo twice the size.
 * layout "marquee": endless sideways rows (home page); a static swipeable row with reduced motion.
 */
export function PhotoGallery({ photos, albumTitle, layout = "masonry" }: { photos: GalleryPhoto[]; albumTitle: string; layout?: "masonry" | "featured" | "marquee" }) {
  const [open, setOpen] = useState<number | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const n = photos.length;

  const show = useCallback(
    (i: number) => {
      const next = ((i % n) + n) % n;
      setOpen(next);
      // Shareable link to the open photo, without adding history entries.
      history.replaceState(null, "", `#photo-${next + 1}`);
    },
    [n],
  );
  const close = useCallback(() => dialogRef.current?.close(), []);

  // Open from a #photo-N link.
  useEffect(() => {
    const m = HASH.exec(location.hash);
    if (m && +m[1] >= 1 && +m[1] <= n) setOpen(+m[1] - 1);
  }, [n]);

  // Sync the dialog element and page scroll with state.
  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open !== null && !d.open) d.showModal();
    document.documentElement.style.overflow = open !== null ? "hidden" : "";
    return () => {
      document.documentElement.style.overflow = "";
    };
  }, [open]);

  const onClose = () => {
    setOpen(null);
    history.replaceState(null, "", location.pathname + location.search);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (open === null) return;
    if (e.key === "ArrowRight") { e.preventDefault(); show(open + 1); }
    if (e.key === "ArrowLeft") { e.preventDefault(); show(open - 1); }
  };

  // Click anywhere except the photo itself, a control or the caption closes.
  const onDialogClick = (e: React.MouseEvent) => {
    if (swiped.current) { swiped.current = false; return; }
    const t = e.target as HTMLElement;
    if (t.closest("button, [data-caption]")) return;
    if (t instanceof HTMLImageElement && onContainedImage(t, e.clientX, e.clientY)) return;
    close();
  };

  // Swipe left/right on touch screens (the photo area is touch-action: pan-y,
  // so horizontal drags reach us instead of being taken by the browser).
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") swipe.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const s = swipe.current;
    swipe.current = null;
    if (!s || open === null) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      swiped.current = true;
      show(open + (dx < 0 ? 1 : -1));
    }
  };

  const photo = open !== null ? photos[open] : null;

  return (
    <>
      {layout === "marquee" ? (
        <Marquee photos={photos} onOpen={show} />
      ) : layout === "featured" ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" data-testid="photo-grid">
          {photos.map((p, i) => (
            <li key={p.id} className={cn(i === 0 && "col-span-2 row-span-2")}>
              <button
                type="button"
                onClick={() => show(i)}
                aria-label={`Open photo ${i + 1} of ${n}: ${p.alt}`}
                className="group relative block aspect-square w-full overflow-hidden rounded-xl bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <Image src={p.image_url} alt={p.alt} fill priority={i === 0}
                  sizes={i === 0 ? "(min-width: 1024px) 560px, 100vw" : "(min-width: 1024px) 280px, (min-width: 640px) 33vw, 50vw"}
                  unoptimized={!canOptimizeImage(p.image_url)}
                  className="object-cover transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
      <ul className="columns-2 gap-3 sm:columns-3 lg:columns-4" data-testid="photo-grid">
        {photos.map((p, i) => (
          <li key={p.id} className="mb-3 break-inside-avoid">
            <button
              type="button"
              onClick={() => show(i)}
              aria-label={`Open photo ${i + 1} of ${n}: ${p.alt}`}
              className="group relative block w-full overflow-hidden rounded-xl bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {p.width && p.height ? (
                <Image
                  src={p.image_url}
                  alt={p.alt}
                  width={p.width}
                  height={p.height}
                  sizes={GRID_SIZES}
                  unoptimized={!canOptimizeImage(p.image_url)}
                  className="h-auto w-full transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
                />
              ) : (
                // Unknown size: reserve a 4:3 box so the grid doesn't jump while loading.
                <span className="relative block aspect-[4/3]">
                  <Image
                    src={p.image_url}
                    alt={p.alt}
                    fill
                    sizes={GRID_SIZES}
                    unoptimized={!canOptimizeImage(p.image_url)}
                    className="object-cover transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
                  />
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
      )}

      <dialog
        ref={dialogRef}
        aria-label={`${albumTitle}: photo viewer`}
        onClose={onClose}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (swipe.current = null)}
        onClick={onDialogClick}
        className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none bg-black p-0 text-white backdrop:bg-black"
      >
        {photo && open !== null && (
          <div className="flex size-full flex-col">
            <div className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
              <p aria-live="polite" className="tabular-nums text-white/80">
                {open + 1} / {n}
              </p>
              <button
                type="button"
                onClick={close}
                aria-label="Close viewer"
                className="grid size-10 place-items-center rounded-full bg-white/10 hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white"
              >
                <X className="size-5" aria-hidden />
              </button>
            </div>

            <div className="relative min-h-0 flex-1 touch-pan-y touch-pinch-zoom">
              <Image
                key={photo.id}
                src={photo.image_url}
                alt={photo.alt}
                fill
                sizes="100vw"
                priority
                unoptimized={!canOptimizeImage(photo.image_url)}
                className="object-contain"
              />
              {/* Warm the neighbours so next/prev is instant. */}
              {n > 1 &&
                [photos[(open + 1) % n], photos[(open - 1 + n) % n]].map((p) => (
                  <Image key={`pre-${p.id}`} src={p.image_url} alt="" fill sizes="100vw" loading="eager" aria-hidden unoptimized={!canOptimizeImage(p.image_url)} className="invisible" />
                ))}
              {n > 1 && (
                <>
                  <NavButton side="left" onClick={() => show(open - 1)} label="Previous photo" />
                  <NavButton side="right" onClick={() => show(open + 1)} label="Next photo" />
                </>
              )}
            </div>

            {/* Always takes its height, so the photo never touches the bottom edge. */}
            <p data-caption className="min-h-12 px-4 py-3 text-center text-sm text-white/85">
              {photo.caption}
            </p>
          </div>
        )}
      </dialog>
    </>
  );
}

function NavButton({ side, onClick, label }: { side: "left" | "right"; onClick: () => void; label: string }) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={cn(
        "absolute top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-black/50 backdrop-blur-sm hover:bg-black/70 focus-visible:outline-2 focus-visible:outline-white",
        side === "left" ? "left-3" : "right-3",
      )}
    >
      <Icon className="size-6" aria-hidden />
    </button>
  );
}

const MARQUEE_SIZES = "(min-width: 640px) 560px, 360px";

/**
 * Endless marquee: each row's items are repeated until the row is long enough,
 * then the whole set is rendered twice and the track slides by -50% (exactly one
 * set, because each item carries its own right padding instead of a flex gap),
 * so the loop never jumps. 8+ photos make two rows moving in opposite directions.
 * Paused on hover, keyboard focus and touch. With prefers-reduced-motion the
 * animated rows are hidden and one plain horizontally scrollable row shows instead.
 */
function Marquee({ photos, onOpen }: { photos: GalleryPhoto[]; onOpen: (i: number) => void }) {
  const [paused, setPaused] = useState(false);
  const resume = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(resume.current), []);
  const indexed = photos.map((p, i) => ({ p, i }));
  const rows = photos.length >= 8 ? [indexed.filter((x) => x.i % 2 === 0), indexed.filter((x) => x.i % 2 === 1)] : [indexed];
  const n = photos.length;

  return (
    <div
      data-testid="marquee"
      onTouchStart={() => { clearTimeout(resume.current); setPaused(true); }}
      onTouchEnd={() => { clearTimeout(resume.current); resume.current = setTimeout(() => setPaused(false), 2500); }}
    >
      <div className="marquee space-y-3 motion-reduce:hidden" data-paused={paused || undefined}>
        {rows.map((row, r) => {
          // At least 6 items per set so one set is wider than any screen.
          const set = Array.from({ length: Math.ceil(6 / row.length) }, () => row).flat();
          return (
            <div key={r} className="overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_4%,black_96%,transparent)]">
              <ul
                className="marquee-track flex w-max"
                data-reverse={r % 2 === 1 || undefined}
                style={{ "--marquee-duration": `${set.length * 7}s` } as React.CSSProperties}
              >
                {[0, 1].map((copy) =>
                  set.map(({ p, i }, k) => {
                    // Only the first occurrence of each photo is reachable; the rest are visual copies.
                    const extra = copy === 1 || k >= row.length;
                    return (
                      <li key={`${copy}-${k}`} className="shrink-0 pr-3" aria-hidden={extra || undefined} data-marquee-item={extra ? "copy" : "main"}>
                        <MarqueePhoto p={p} label={`Open photo ${i + 1} of ${n}: ${p.alt}`} onClick={() => onOpen(i)} tabIndex={extra ? -1 : undefined} />
                      </li>
                    );
                  }),
                )}
              </ul>
            </div>
          );
        })}
      </div>
      <ul data-testid="marquee-static" className="hidden snap-x gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:thin] motion-reduce:flex">
        {indexed.map(({ p, i }) => (
          <li key={p.id} className="shrink-0 snap-start">
            <MarqueePhoto p={p} label={`Open photo ${i + 1} of ${n}: ${p.alt}`} onClick={() => onOpen(i)} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function MarqueePhoto({ p, label, onClick, tabIndex }: { p: GalleryPhoto; label: string; onClick: () => void; tabIndex?: number }) {
  const h = 380;
  const w = p.width && p.height ? Math.round((p.width / p.height) * h) : Math.round((h * 4) / 3);
  return (
    <button
      type="button"
      onClick={onClick}
      tabIndex={tabIndex}
      aria-label={label}
      className="group block overflow-hidden rounded-2xl bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <Image src={p.image_url} alt={p.alt} width={w} height={h} sizes={MARQUEE_SIZES} loading="lazy"
        unoptimized={!canOptimizeImage(p.image_url)}
        className="h-[260px] w-auto max-w-none object-cover transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none sm:h-[380px]" />
    </button>
  );
}
