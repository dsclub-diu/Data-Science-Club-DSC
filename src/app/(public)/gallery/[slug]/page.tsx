import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarDays, CalendarRange, Images } from "lucide-react";
import { photoCount } from "@/components/gallery/album-card";
import { PhotoGallery } from "@/components/gallery/photo-gallery";
import { formatCalendarDate } from "@/lib/event-format";
import { getAlbumBySlug, getAlbumPhotos } from "@/lib/gallery";

type Props = { params: Promise<{ slug: string }> };

// Rendered on first visit, then cached (ISR); edits call revalidatePublic() (src/lib/public-cache.ts).
export const revalidate = 60;
export const dynamicParams = true;
export async function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const album = await getAlbumBySlug((await params).slug);
  if (!album) return { title: "Album not found" };
  return {
    title: album.title,
    description: album.description?.slice(0, 160) ?? `${photoCount(album.photo_count)} from the Data Science Club, DIU.`,
    openGraph: album.cover_url ? { images: [{ url: album.cover_url, alt: album.cover_alt ?? "" }] } : undefined,
  };
}

export default async function AlbumPage({ params }: Props) {
  const album = await getAlbumBySlug((await params).slug);
  if (!album) notFound();
  const photos = await getAlbumPhotos(album.id);

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-12">
      <Link href="/gallery" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> All albums
      </Link>

      <header className="glass mt-4 mb-8 rounded-2xl p-6 md:p-8">
        <h1 className="text-3xl font-bold md:text-4xl">{album.title}</h1>
        <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
          {album.taken_on && (
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="size-4 text-brand-blue" aria-hidden />
              {formatCalendarDate(album.taken_on)}
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <Images className="size-4 text-brand-blue" aria-hidden />
            {photoCount(photos.length)}
          </span>
          {album.event_slug && (
            <Link href={`/events/${album.event_slug}`} className="inline-flex items-center gap-1.5 text-brand-blue hover:underline">
              <CalendarRange className="size-4" aria-hidden />
              {album.event_title}
            </Link>
          )}
        </p>
        {album.description && <p className="mt-4 max-w-3xl whitespace-pre-line text-muted-foreground">{album.description}</p>}
      </header>

      {photos.length === 0 ? (
        <p className="glass rounded-2xl p-8 text-center text-muted-foreground">No photos in this album yet.</p>
      ) : (
        <PhotoGallery photos={photos} albumTitle={album.title} />
      )}
    </main>
  );
}
