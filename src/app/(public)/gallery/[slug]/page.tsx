import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { ArrowLeft, CalendarDays, CalendarRange, Images } from "lucide-react";
import { photoCount } from "@/components/gallery/album-card";
import { PhotoGallery } from "@/components/gallery/photo-gallery";
import { formatMonthYear } from "@/lib/event-format";
import { getAlbumBySlug, getGalleryBlock, getGalleryOverview } from "@/lib/gallery";

type Props = { params: Promise<{ slug: string }> };

// Prebuilt for every gallery block (event, album, "general") at build time, new ones rendered on first
// visit, then cached (ISR); edits call revalidatePublic() (src/lib/public-cache.ts).
export const revalidate = 300;
export const dynamicParams = true;
export async function generateStaticParams() {
  const res = await getGalleryOverview(); // never throws; { ok: false } without a database (e.g. CI's dummy env)
  return res.ok ? res.blocks.map((b) => ({ slug: b.slug })) : [];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const block = await getGalleryBlock((await params).slug);
  if (!block) return { title: "Photos not found" };
  const cover = block.photos[0];
  return {
    title: block.kind === "general" ? "General photos" : block.title,
    description: `${photoCount(block.photos.length)} from the Data Science Club, DIU.`,
    openGraph: cover ? { images: [{ url: cover.image_url, alt: cover.alt }] } : undefined,
  };
}

/** One gallery block: an event's photos, an album without an event, or "general". */
export default async function GalleryBlockPage({ params }: Props) {
  const slug = (await params).slug;
  const block = await getGalleryBlock(slug);
  if (!block) {
    // Old album links: an album linked to an event now lives in that event's block.
    const album = await getAlbumBySlug(slug);
    if (album?.event_slug && album.event_slug !== slug) permanentRedirect(`/gallery/${album.event_slug}`);
    notFound();
  }
  const album = block.kind === "album" ? await getAlbumBySlug(block.slug) : null;

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-12">
      <Link href="/gallery" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> All photos
      </Link>

      <header className="glass mt-4 mb-8 rounded-2xl p-6 md:p-8">
        <h1 className="text-3xl font-bold md:text-4xl">{block.kind === "general" ? "General photos" : block.title}</h1>
        <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays className="size-4 text-brand-blue" aria-hidden />
            {formatMonthYear(block.date)}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Images className="size-4 text-brand-blue" aria-hidden />
            {photoCount(block.photos.length)}
          </span>
          {block.event_slug && (
            <Link href={`/events/${block.event_slug}`} className="inline-flex items-center gap-1.5 font-medium text-brand-blue hover:underline" data-testid="block-event-link">
              <CalendarRange className="size-4" aria-hidden />
              View the event
            </Link>
          )}
        </p>
        {album?.description && <p className="mt-4 max-w-3xl whitespace-pre-line text-muted-foreground">{album.description}</p>}
      </header>

      <PhotoGallery photos={block.photos} albumTitle={block.title} />
    </main>
  );
}
