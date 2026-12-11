import { z } from "zod";

/** Events are entered in Dhaka time (UTC+6, no DST). "2026-12-20T15:00" <-> ISO instant. */
export const dhakaInputToIso = (v: string) => new Date(`${v}:00+06:00`).toISOString();
export const isoToDhakaInput = (iso: string) => new Date(new Date(iso).getTime() + 6 * 3600_000).toISOString().slice(0, 16);

export const slugify = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/, "");

const url = z.string().trim().max(500).refine((u) => !u || /^https?:\/\/\S+$/i.test(u), "Links must start with https://").transform((v) => v || null);
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

export const eventSchema = z.object({
  title: z.string().trim().min(1, "Add a title.").max(160),
  slug: z.string().trim().max(80).regex(SLUG, "Slug: lower-case letters, numbers and dashes."),
  summary: z.string().trim().max(300).transform((v) => v || null),
  description: z.string().trim().max(10000).transform((v) => v || null),
  starts_local: z.string().regex(LOCAL, "Pick a start time."),
  ends_local: z.string().regex(LOCAL, "Pick an end time."),
  location: z.string().trim().max(200).transform((v) => v || null),
  online_url: url,
  registration_url: url,
  cover_image_url: url,
  status: z.enum(["draft", "published", "cancelled"]),
}).refine((e) => e.ends_local >= e.starts_local, { message: "The event ends before it starts.", path: ["ends_local"] });
export type EventInput = z.input<typeof eventSchema>;

export const albumSchema = z.object({
  title: z.string().trim().min(1, "Add a title.").max(160),
  slug: z.string().trim().max(80).regex(SLUG, "Slug: lower-case letters, numbers and dashes."),
  description: z.string().trim().max(2000).transform((v) => v || null),
  event_id: z.string().transform((v) => v || null),
  taken_on: z.string().refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v)).transform((v) => v || null),
  status: z.enum(["draft", "published"]),
});
export type AlbumInput = z.input<typeof albumSchema>;

export const photoSchema = z.object({
  image_url: z.string().url().refine((u) => /^https?:\/\//.test(u)),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  alt: z.string().trim().min(1, "Describe the photo (alt text).").max(300),
  caption: z.string().trim().max(300).nullable(),
});
export type PhotoInput = z.input<typeof photoSchema>;

/** Storage object path from a public URL in one of our buckets, or null. */
export function storagePathOf(publicUrl: string, bucket: string): string | null {
  const marker = `/storage/v1/object/public/${bucket}/`;
  const i = publicUrl.indexOf(marker);
  return i === -1 ? null : decodeURIComponent(publicUrl.slice(i + marker.length));
}
