/**
 * Event date formatting. Always shown in Dhaka time: the club is at DIU,
 * and server-rendered pages would otherwise use the server's timezone.
 */
export const EVENT_TZ = "Asia/Dhaka";

const fmt = (opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: EVENT_TZ, ...opts });

const dayKey = fmt({ year: "numeric", month: "2-digit", day: "2-digit" });
const date = fmt({ weekday: "short", day: "numeric", month: "short", year: "numeric" });
const time = fmt({ hour: "numeric", minute: "2-digit", hour12: true });
const month = fmt({ month: "short" });
const day = fmt({ day: "numeric" });

/**
 * "Fri, 12 Dec 2026 · 3:00 pm – 5:00 pm" (spans days: "… → Sat, 13 Dec 2026 · 1:00 pm").
 * All-day events show the date only: "Sun, 12 Jul 2026" (or "Sun, 12 Jul 2026 → Mon, 13 Jul 2026").
 * A timed event without an end time (ends when it starts): "Fri, 12 Dec 2026 · 3:00 pm".
 */
export function formatEventRange(startsAt: string, endsAt: string, allDay = false) {
  const s = new Date(startsAt),
    e = new Date(endsAt);
  const sameDay = dayKey.format(s) === dayKey.format(e);
  if (allDay) return sameDay ? date.format(s) : `${date.format(s)} → ${date.format(e)}`;
  if (startsAt === endsAt || s.getTime() === e.getTime()) return `${date.format(s)} · ${time.format(s)}`;
  if (sameDay) {
    return `${date.format(s)} · ${time.format(s)} – ${time.format(e)}`;
  }
  return `${date.format(s)} · ${time.format(s)} → ${date.format(e)} · ${time.format(e)}`;
}

const calendarDate = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });

/** A date-only value ("2026-11-01") as "1 Nov 2026". No timezone shift: it is a calendar date, not an instant. */
export function formatCalendarDate(isoDate: string) {
  return calendarDate.format(new Date(`${isoDate}T00:00:00Z`));
}

/** Calendar-tile parts: { month: "Dec", day: "12" } */
export function eventDateParts(startsAt: string) {
  const s = new Date(startsAt);
  return { month: month.format(s), day: day.format(s) };
}

export type EventTiming = "upcoming" | "live" | "past";
export function eventTiming(startsAt: string, endsAt: string, now = new Date()): EventTiming {
  if (now < new Date(startsAt)) return "upcoming";
  if (now <= new Date(endsAt)) return "live";
  return "past";
}

const instant = fmt({ day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });
/** A timestamp in Dhaka time: "12 Dec 2026, 3:05 pm". */
export function formatInstant(iso: string) {
  return instant.format(new Date(iso));
}

const monthYear = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "long", year: "numeric" });
/** "2027-06-01" -> "June 2027". */
export function formatMonthYear(isoDate: string | null | undefined) {
  if (!isoDate) return "—"; // imported members may have no graduation date (migration 031)
  return monthYear.format(new Date(`${isoDate.slice(0, 10)}T00:00:00Z`));
}

/** "11 Dec 2026" for a timestamp, in Dhaka time. */
export function formatDay(iso: string) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
}
