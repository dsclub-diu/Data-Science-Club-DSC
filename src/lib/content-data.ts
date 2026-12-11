/** Content helpers without zod, safe for client components. */
/** Events are entered in Dhaka time (UTC+6, no DST). "2026-12-20T15:00" <-> ISO instant. */
export const dhakaInputToIso = (v: string) => new Date(`${v}:00+06:00`).toISOString();
export const isoToDhakaInput = (iso: string) => new Date(new Date(iso).getTime() + 6 * 3600_000).toISOString().slice(0, 16);

export const slugify = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/, "");
