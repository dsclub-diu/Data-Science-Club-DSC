import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarDays, ExternalLink, Globe, Images, MapPin, Video } from "lucide-react";
import { EventStatusBadge } from "@/components/event-card";
import { Button } from "@/components/ui/button";
import { eventTiming, formatEventRange } from "@/lib/event-format";
import { getEventBySlug, getEvents } from "@/lib/events";
import { canOptimizeImage } from "@/lib/image-src";
import { getEventPhotos } from "@/lib/gallery";
import { PhotoGallery } from "@/components/gallery/photo-gallery";

type Props = { params: Promise<{ slug: string }> };

// Prebuilt for every public event at build time, new ones rendered on first visit, then cached (ISR);
// edits call revalidatePublic() (src/lib/public-cache.ts).
export const revalidate = 300;
export const dynamicParams = true;
export async function generateStaticParams() {
  const res = await getEvents(); // never throws; { ok: false } without a database (e.g. CI's dummy env)
  return res.ok ? [...res.upcoming, ...res.past].map((e) => ({ slug: e.slug })) : [];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const event = await getEventBySlug((await params).slug);
  if (!event) return { title: "Event not found" };
  return { title: event.title, description: event.summary ?? undefined };
}

export default async function EventPage({ params }: Props) {
  const event = await getEventBySlug((await params).slug);
  if (!event) notFound();

  const photos = await getEventPhotos(event.id);
  const now = new Date();
  const timing = eventTiming(event.starts_at, event.ends_at, now);
  const cancelled = event.status === "cancelled";
  // One link field: "Register" while the event is ahead, "Event website" once it's over.
  const link = !cancelled && event.registration_url ? { href: event.registration_url, past: timing === "past" } : null;
  const showJoin = !cancelled && timing !== "past" && event.online_url;

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-12">
      <Link href="/events" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> All events
      </Link>

      <article className="glass mt-4 overflow-hidden rounded-2xl">
        {event.cover_image_url && (
          // Arbitrary https URLs, so not optimised by next/image.
          <Image src={event.cover_image_url} alt="" width={1200} height={630} priority sizes="(min-width: 768px) 736px, 100vw"
            unoptimized={!canOptimizeImage(event.cover_image_url)} className="aspect-[1200/630] w-full object-cover" />
        )}
        <div className="p-6 md:p-8">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className={`text-3xl font-bold md:text-4xl ${cancelled ? "line-through decoration-2" : ""}`}>{event.title}</h1>
            <EventStatusBadge event={event} now={now} />
          </div>
          {cancelled && <p className="mt-2 text-sm text-destructive">This event has been cancelled.</p>}

          <dl className="mt-5 space-y-2 text-sm">
            <div className="flex items-start gap-2">
              <dt><CalendarDays className="mt-0.5 size-4 text-brand-blue" aria-label="When" /></dt>
              <dd>{formatEventRange(event.starts_at, event.ends_at, event.all_day)}{!event.all_day && <> <span className="text-muted-foreground">(Dhaka time)</span></>}</dd>
            </div>
            {event.location && (
              <div className="flex items-start gap-2">
                <dt><MapPin className="mt-0.5 size-4 text-brand-blue" aria-label="Where" /></dt>
                <dd>{event.location}</dd>
              </div>
            )}
            {event.online_url && (
              <div className="flex items-start gap-2">
                <dt><Video className="mt-0.5 size-4 text-brand-blue" aria-label="Online" /></dt>
                <dd>Online{timing === "past" ? "" : " (link below)"}</dd>
              </div>
            )}
          </dl>

          {(link || showJoin) && (
            <div className="mt-6 flex flex-wrap gap-3">
              {link && (
                <Button asChild variant={link.past ? "outline" : "default"}>
                  <a href={link.href} target="_blank" rel="noopener noreferrer" data-testid="event-link">
                    {link.past ? <><Globe aria-hidden /> Event website</> : <>Register</>} <ExternalLink aria-hidden />
                  </a>
                </Button>
              )}
              {showJoin && (
                <Button asChild variant="outline">
                  <a href={event.online_url!} target="_blank" rel="noopener noreferrer">
                    Join online <ExternalLink aria-hidden />
                  </a>
                </Button>
              )}
            </div>
          )}

          {event.summary && <p className="mt-6 text-lg">{event.summary}</p>}
          {event.description && (
            <div className="mt-4 whitespace-pre-line text-muted-foreground">{event.description}</div>
          )}

          {photos.length > 0 && (
            <section aria-labelledby="photos-h" className="mt-8 border-t pt-6" data-testid="event-photos">
              <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
                <h2 id="photos-h" className="flex items-center gap-2 text-xl font-semibold"><Images className="size-5 text-brand-blue" aria-hidden /> Photos</h2>
                <Link href={`/gallery/${event.slug}`} className="text-sm font-medium text-brand-blue hover:underline">View in gallery</Link>
              </div>
              <PhotoGallery photos={photos} albumTitle={event.title} />
            </section>
          )}
        </div>
      </article>
    </main>
  );
}
