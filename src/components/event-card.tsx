import Link from "next/link";
import { MapPin, Video } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ClubEvent } from "@/lib/events";
import { eventDateParts, eventTiming, formatEventRange } from "@/lib/event-format";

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

export function EventCard({ event, now, past = false }: { event: ClubEvent; now?: Date; past?: boolean }) {
  const { month, day } = eventDateParts(event.starts_at);
  const cancelled = event.status === "cancelled";
  return (
    <li>
      <Link
        href={`/events/${event.slug}`}
        className={cn(
          "glass group flex gap-5 rounded-2xl p-5 transition-colors hover:border-brand-blue/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          (past || cancelled) && "opacity-80",
        )}
      >
        <div
          aria-hidden
          className={cn(
            "flex w-14 shrink-0 flex-col items-center justify-center self-start rounded-xl py-2 sm:w-16",
            past ? "bg-muted text-muted-foreground" : "bg-brand-blue/10 text-brand-blue",
          )}
        >
          <span className="text-xs font-semibold tracking-wider uppercase">{month}</span>
          <span className="font-heading text-2xl leading-none font-bold">{day}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className={cn("font-heading text-lg font-semibold group-hover:text-brand-blue", cancelled && "line-through decoration-1")}>
              {event.title}
            </h3>
            <EventStatusBadge event={event} now={now} />
          </div>
          <p className="mt-0.5 text-sm text-muted-foreground">{formatEventRange(event.starts_at, event.ends_at)}</p>
          {event.summary && <p className="mt-2 line-clamp-2 text-sm">{event.summary}</p>}
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {event.location && (
              <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" aria-hidden />{event.location}</span>
            )}
            {event.online_url && (
              <span className="inline-flex items-center gap-1"><Video className="size-3.5" aria-hidden />Online</span>
            )}
          </div>
        </div>
      </Link>
    </li>
  );
}
