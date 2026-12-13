import Image from "next/image";
import Link from "next/link";
import { CalendarDays, Images } from "lucide-react";
import { formatMonthYear } from "@/lib/event-format";
import type { GalleryBlock } from "@/lib/gallery";
import { canOptimizeImage } from "@/lib/image-src";
import { cn } from "@/lib/utils";

export function photoCount(n: number) {
  return `${n} ${n === 1 ? "photo" : "photos"}`;
}

/**
 * Bento cells for n photos (grid classes for the container + one class per tile).
 * 1 = full, 2 = split, 3 = big + 2 stacked, 4 = big + 2 small + 1 wide,
 * 5+ = big + 2x2 small (the last shows "+N" for the rest).
 */
function collage(n: number): { grid: string; cells: string[] } {
  if (n <= 1) return { grid: "grid-cols-1 grid-rows-1", cells: [""] };
  if (n === 2) return { grid: "grid-cols-2 grid-rows-1", cells: ["", ""] };
  if (n === 3) return { grid: "grid-cols-3 grid-rows-2", cells: ["col-span-2 row-span-2", "", ""] };
  if (n === 4) return { grid: "grid-cols-4 grid-rows-2", cells: ["col-span-2 row-span-2", "", "", "col-span-2"] };
  return { grid: "grid-cols-4 grid-rows-2", cells: ["col-span-2 row-span-2", "", "", "", ""] };
}

/** A gallery block (an event, an album or "General"): photo collage, title, month + year, photo count. */
export function BlockCard({ block, priority = false }: { block: GalleryBlock; priority?: boolean }) {
  const total = block.photos.length;
  const { grid, cells } = collage(total);
  const shown = block.photos.slice(0, cells.length);
  const rest = total - shown.length;
  return (
    <li>
      <Link
        href={`/gallery/${block.slug}`}
        data-testid="gallery-block"
        className="glass group flex h-[420px] flex-col overflow-hidden rounded-2xl transition-colors hover:border-brand-blue/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <div className="relative min-h-0 flex-1 bg-muted">
          {shown.length ? (
            <div data-testid="collage" data-count={shown.length} className={cn("grid size-full gap-1", grid)}>
              {shown.map((p, i) => {
                const big = i === 0 && total >= 3;
                const more = i === shown.length - 1 && rest > 0;
                return (
                  <div key={p.id} className={cn("relative overflow-hidden", cells[i])}>
                    <Image
                      src={p.image_url}
                      alt={p.alt}
                      fill
                      sizes={total === 1 || big ? "(min-width: 768px) 560px, 100vw" : "(min-width: 768px) 280px, 50vw"}
                      unoptimized={!canOptimizeImage(p.image_url)}
                      priority={priority && i === 0}
                      className="object-cover transition-transform duration-500 group-hover:scale-[1.04] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
                    />
                    {more && (
                      <span data-testid="collage-more" className="absolute inset-0 grid place-items-center bg-black/55 font-heading text-2xl font-semibold text-white">
                        +{rest}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid size-full place-items-center text-muted-foreground">
              <Images className="size-10" aria-hidden />
            </div>
          )}
          <span className="absolute right-3 bottom-3 inline-flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-sm">
            <Images className="size-3.5" aria-hidden /> {photoCount(total)}
          </span>
        </div>
        <div className="shrink-0 p-5">
          <h2 className="truncate font-heading text-lg font-semibold group-hover:text-brand-blue">{block.title}</h2>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <CalendarDays className="size-3.5" aria-hidden />
              {formatMonthYear(block.date)}
            </span>
            {block.kind === "event" && <span>Event photos</span>}
          </p>
        </div>
      </Link>
    </li>
  );
}
