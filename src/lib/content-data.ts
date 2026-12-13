/** Content helpers without zod, safe for client components. */
/** Events are entered in Dhaka time (UTC+6, no DST). "2026-12-20T15:00" <-> ISO instant. */
export const dhakaInputToIso = (v: string) => new Date(`${v}:00+06:00`).toISOString();
export const isoToDhakaInput = (iso: string) => new Date(new Date(iso).getTime() + 6 * 3600_000).toISOString().slice(0, 16);

export const slugify = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/, "");

/** Today's date in Dhaka, "2026-12-12". */
export const dhakaToday = (now = new Date()) => isoToDhakaInput(now.toISOString()).slice(0, 10);

export type EventWhen = { starts_date: string; starts_time: string; ends_date: string; ends_time: string };

/**
 * Form fields (Dhaka) -> stored instants. No start time = all-day: Dhaka 00:00 of the
 * first day to the last millisecond of the last day. Timed without an end time: ends when
 * it starts (or at the end of a later end date).
 */
export function eventWhenToIso(w: EventWhen) {
  const endDate = w.ends_date || w.starts_date;
  const endOfDay = (d: string) => new Date(new Date(dhakaInputToIso(`${d}T00:00`)).getTime() + 86_400_000 - 1).toISOString();
  if (!w.starts_time) return { all_day: true, starts_at: dhakaInputToIso(`${w.starts_date}T00:00`), ends_at: endOfDay(endDate) };
  const starts_at = dhakaInputToIso(`${w.starts_date}T${w.starts_time}`);
  const ends_at = w.ends_time ? dhakaInputToIso(`${endDate}T${w.ends_time}`) : endDate === w.starts_date ? starts_at : endOfDay(endDate);
  return { all_day: false, starts_at, ends_at };
}

/** Stored instants -> form fields (Dhaka). */
export function isoToEventWhen(startsAt: string, endsAt: string, allDay: boolean): EventWhen {
  const s = isoToDhakaInput(startsAt), e = isoToDhakaInput(endsAt);
  if (allDay) return { starts_date: s.slice(0, 10), starts_time: "", ends_date: e.slice(0, 10) === s.slice(0, 10) ? "" : e.slice(0, 10), ends_time: "" };
  return { starts_date: s.slice(0, 10), starts_time: s.slice(11), ends_date: e.slice(0, 10) === s.slice(0, 10) ? "" : e.slice(0, 10), ends_time: startsAt === endsAt ? "" : e.slice(11) };
}
