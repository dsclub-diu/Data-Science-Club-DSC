import Image from "next/image";
import Link from "next/link";
import { CalendarDays, Images } from "lucide-react";
import { formatMonthYear } from "@/lib/event-format";
import type { GalleryBlock } from "@/lib/gallery";
import { canOptimizeImage } from "@/lib/image-src";

export function photoCount(n: number) {
  return `${n} ${n === 1 ? "photo" : "photos"}`;
}

/** A gallery block (an event, an album or "General"): cover, title, month + year, photo count. */
export function BlockCard({ block, priority = false }: { block: GalleryBlock; priority?: boolean }) {
  const cover = block.photos[0];
  return (
    <li>
      <Link
        href={`/gallery/${block.slug}`}
        data-testid="gallery-block"
        className="glass group block overflow-hidden rounded-2xl transition-colors hover:border-brand-blue/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <div className="relative aspect-[4/3] overflow-hidden bg-muted">
          {cover ? (
            <Image
              src={cover.image_url}
              alt={cover.alt}
              fill
              sizes="(min-width: 1024px) 352px, (min-width: 640px) 50vw, 100vw"
              unoptimized={!canOptimizeImage(cover.image_url)}
              priority={priority}
              className="object-cover transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
            />
          ) : (
            <div className="grid size-full place-items-center text-muted-foreground">
              <Images className="size-10" aria-hidden />
            </div>
          )}
          <span className="absolute right-3 bottom-3 inline-flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-sm">
            <Images className="size-3.5" aria-hidden /> {photoCount(block.photos.length)}
          </span>
        </div>
        <div className="p-5">
          <h2 className="font-heading text-lg font-semibold group-hover:text-brand-blue">{block.title}</h2>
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
