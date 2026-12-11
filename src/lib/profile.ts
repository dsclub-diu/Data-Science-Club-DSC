/** Profile form (shared by /dashboard/profile and its server action). */
import { z } from "zod";
import { INTERESTS, normalizeBdPhone, type Interest } from "@/lib/membership";

const INTEREST_VALUES = INTERESTS.map((i) => i.value) as [Interest, ...Interest[]];

export const VISIBILITY = [
  { key: "show_department", label: "Department", hint: "Shown by default." },
  { key: "show_batch", label: "Batch", hint: "Shown by default." },
  { key: "show_email", label: "Email address", hint: "Your Google sign-in email." },
  { key: "show_linkedin", label: "GitHub / LinkedIn link", hint: "From your membership details." },
  { key: "show_phone", label: "Phone number", hint: "Think twice: this is public." },
] as const;
export type VisibilityKey = (typeof VISIBILITY)[number]["key"];

export const profileSchema = z.object({
  full_name: z.string().trim().transform((v) => v.replace(/\s+/g, " "))
    .pipe(z.string().min(2, "Enter your full name.").max(100, "Keep it under 100 characters.")),
  phone: z.string().trim().refine((v) => v === "" || normalizeBdPhone(v) !== null, "Enter a Bangladeshi mobile number, e.g. 01712345678.")
    .transform((v) => (v ? normalizeBdPhone(v)! : "")),
  github_linkedin: z.string().trim().max(300, "Keep it under 300 characters.")
    .refine((v) => v === "" || /^https?:\/\/\S+$/.test(v), "Paste a full link starting with https://"),
  interests: z.array(z.enum(INTEREST_VALUES)).max(INTERESTS.length),
  email_opt_out: z.boolean(),
  show_department: z.boolean(),
  show_batch: z.boolean(),
  show_email: z.boolean(),
  show_linkedin: z.boolean(),
  show_phone: z.boolean(),
});
export type ProfileInput = z.input<typeof profileSchema>;
export type ProfileData = z.output<typeof profileSchema>;

export const AVATAR_MAX_PX = 512;
