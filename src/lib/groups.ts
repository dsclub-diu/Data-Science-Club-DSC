/**
 * Course study groups (migration 015): shared schema for the form and its
 * server action, plus row types. The database re-checks every rule.
 */
import { z } from "zod";

export type GroupCard = {
  id: string; course_code: string; title: string; description: string | null; status: "open" | "hidden";
  created_by: string | null; creator_name: string | null; member_count: number; joined: boolean; created_at: string;
};
export const GROUP_COLUMNS = "id, course_code, title, description, status, created_by, creator_name, member_count, joined, created_at";

export type RosterRow = {
  member_id: string; full_name: string | null; avatar_url: string | null; department: string | null;
  batch: string | null; joined_at: string; is_creator: boolean;
};

export const DISCORD_RE = /^https:\/\/(discord\.gg|discord\.com\/invite)\/[A-Za-z0-9-]{2,40}$/;

export const groupSchema = z.object({
  course_code: z.string().trim().toUpperCase().transform((v) => v.replace(/\s+/g, " "))
    .pipe(z.string().regex(/^[A-Z0-9][A-Z0-9 -]{1,14}$/, "Course code: letters, digits and spaces, e.g. CSE 311.")),
  title: z.string().trim().min(3, "Title needs at least 3 characters.").max(100, "Keep the title under 100 characters."),
  description: z.string().trim().max(2000, "Keep the description under 2000 characters.").optional().transform((v) => v || null),
  discord_url: z.string().trim().optional()
    .refine((v) => !v || DISCORD_RE.test(v), "Use a Discord invite link, e.g. https://discord.gg/abc123")
    .transform((v) => v || null),
});
export type GroupInput = z.input<typeof groupSchema>;

/** Search text safe to embed in a PostgREST or() filter. */
export const cleanGroupSearch = (q: string) => q.replace(/[^\p{L}\p{N}\s-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60);
