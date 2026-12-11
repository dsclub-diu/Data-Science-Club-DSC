import { z } from "zod";

export const RESOURCE_TYPES = ["article", "video", "course", "book", "dataset", "tool", "paper", "other"] as const;
export type ResourceType = (typeof RESOURCE_TYPES)[number];
export const typeLabel = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export type Resource = {
  id: string; title: string; url: string; type: ResourceType; tags: string[]; description: string | null;
  status: "pending" | "approved" | "rejected"; created_by: string | null; author_name: string | null; created_at: string;
};
export const RESOURCE_COLUMNS = "id, title, url, type, tags, description, status, created_by, author_name, created_at";

/** Shared by the share form and its action; the DB re-checks. */
export const resourceSchema = z.object({
  title: z.string().trim().min(3, "Title needs at least 3 characters.").max(150),
  url: z.string().trim().max(500).refine((u) => { try { return ["http:", "https:"].includes(new URL(u).protocol); } catch { return false; } }, "Enter a full link starting with https://"),
  type: z.enum(RESOURCE_TYPES),
  tags: z.array(z.string().trim().toLowerCase().max(30)).max(8, "Up to 8 tags."),
  description: z.string().trim().max(500).optional().transform((v) => v || null),
});
export type ResourceInput = z.input<typeof resourceSchema>;

export const parseTags = (s: string) => [...new Set(s.split(/[,#]/).map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 8);
/** Search text safe to embed in a PostgREST or() filter. */
export const cleanSearch = (q: string) => q.replace(/[^\p{L}\p{N}\s.+#-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60);
