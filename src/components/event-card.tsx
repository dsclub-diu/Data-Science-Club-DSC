import Image from "next/image";
import Link from "next/link";
import { Link2, MapPin, Video } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ClubEvent } from "@/lib/events";
import { eventDateParts, eventTiming, formatEventRange } from "@/lib/event-format";
import { canOptimizeImage } from "@/lib/image-src";

export function EventStatusBadge({ event, now }: { event: ClubEvent; now?: Date }) {
  if (event.status === "cancelled") {
    return <span className="rounded-full bg-destructive/15 px-2.5 py-0.5 text-xs font-medium text-destructive">Cancelled</span>;
  }
  if (eventTiming(event.starts_at, event.ends_at, now) === "live") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-green/15 px-2.5 py-0.5 text-xs font-medium text-brand-green-ink">
        <span className="size-1.5 animate-pulse rounded-full bg-brand-green motion-reduce:animate-none" aria-hidden />
        Happening now
      </span>
    );
  }
  return null;
}

function DateBadge({ month, day, past, overlay = false }: { month: string; day: string; past: boolean; overlay?: boolean }) {
  return (
    <div
      aria-hidden
      className={cn(
        "flex w-14 shrink-0 flex-col items-center justify-center rounded-xl py-2 sm:w-16",
        overlay
          ? "absolute top-2 left-2 w-12 py-1.5 shadow-md ring-1 ring-black/10 backdrop-blur-sm sm:w-12 bg-background/85 text-foreground"
          : past ? "self-start bg-muted text-muted-foreground" : "self-start bg-brand-blue/10 text-brand-blue",
      )}
    >
      <span className={cn("text-xs font-semibold tracking-wider uppercase", overlay && "text-[0.65rem]")}>{month}</span>
      <span className={cn("font-heading leading-none font-bold", overlay ? "text-xl" : "text-2xl")}>{day}</span>
    </div>
  );
}

export function EventCard({ event, now, past = false }: { event: ClubEvent; now?: Date; past?: boolean }) {
  const { month, day } = eventDateParts(event.starts_at);
  const cancelled = event.status === "cancelled";
  const cover = event.cover_image_url;
  return (
    <li>
      <Link
        href={`/events/${event.slug}`}
        className={cn(
          "glass group flex gap-5 rounded-2xl p-5 transition-colors hover:border-brand-blue/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          cover && "flex-col gap-4 sm:flex-row sm:gap-5",
          (past || cancelled) && "opacity-80",
        )}
      >
        {cover ? (
          <div className="relative aspect-[16/10] w-full shrink-0 self-start overflow-hidden rounded-xl bg-muted sm:aspect-auto sm:h-[100px] sm:w-40">
            <Image src={cover} alt="" fill sizes="(min-width: 640px) 160px, 100vw" unoptimized={!canOptimizeImage(cover)}
              className="object-cover transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none" />
            <DateBadge month={month} day={day} past={past} overlay />
          </div>
        ) : (
          <DateBadge month={month} day={day} past={past} />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className={cn("font-heading text-lg font-semibold group-hover:text-brand-blue", cancelled && "line-through decoration-1")}>
              {event.title}
            </h3>
            <EventStatusBadge event={event} now={now} />
          </div>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {formatEventRange(event.starts_at, event.ends_at, event.all_day)}
            {event.location && <> · <MapPin className="inline size-3.5 align-[-2px]" aria-hidden /> {event.location}</>}
          </p>
          {event.summary && <p className="mt-2 line-clamp-2 text-sm">{event.summary}</p>}
          {(event.online_url || event.registration_url) && (
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              {event.online_url && <span className="inline-flex items-center gap-1"><Video className="size-3.5" aria-hidden />Online</span>}
              {event.registration_url && (
                <span className="inline-flex items-center gap-1" data-testid="card-link">
                  <Link2 className="size-3.5" aria-hidden />{past ? "Event website" : "Registration link"}
                </span>
              )}
            </div>
          )}
        </div>
      </Link>
    </li>
  );
}
