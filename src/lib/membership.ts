/**
 * Membership application (members table, migration 007): shared constants and
 * the zod schema used by both the form (react-hook-form) and the server
 * action. The database re-checks every rule with CHECK constraints.
 */
import { z } from "zod";

export const INTERESTS = [
  { value: "analytics", label: "Data analytics" },
  { value: "machine-learning", label: "Machine learning" },
  { value: "deep-learning", label: "Deep learning" },
  { value: "nlp", label: "NLP" },
  { value: "computer-vision", label: "Computer vision" },
  { value: "data-engineering", label: "Data engineering" },
  { value: "visualization", label: "Visualization" },
  { value: "competitions", label: "Competitions (Kaggle etc.)" },
  { value: "research", label: "Research" },
] as const;
export type Interest = (typeof INTERESTS)[number]["value"];
const INTEREST_VALUES = INTERESTS.map((i) => i.value) as [Interest, ...Interest[]];

export const interestLabel = (v: string) => INTERESTS.find((i) => i.value === v)?.label ?? v;

/** Suggestions only; any department can be typed. */
export const DEPARTMENTS = [
  "CSE", "SWE", "CIS", "MCT", "ITM", "EEE", "Civil Engineering", "Textile Engineering",
  "Architecture", "BBA", "English", "Law", "JMC", "Pharmacy", "NFE", "Public Health",
];

export const MEMBER_STATUSES = ["pending", "active", "alumni", "suspended", "rejected"] as const;
export type MemberStatus = (typeof MEMBER_STATUSES)[number];

/** Bangladeshi mobile number -> "01XXXXXXXXX", or null if it isn't one. */
export function normalizeBdPhone(raw: string): string | null {
  const digits = raw.replace(/[\s\-()]/g, "");
  const m = /^(?:\+?880|0)?(1[3-9]\d{8})$/.exec(digits);
  return m ? `0${m[1]}` : null;
}

const bdPhone = (msg: string) =>
  z.string().trim().refine((v) => normalizeBdPhone(v) !== null, msg).transform((v) => normalizeBdPhone(v)!);

/** "YYYY-MM" from <input type="month">. */
const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

export const applicationSchema = z.object({
  full_name: z.string().trim().transform((v) => v.replace(/\s+/g, " "))
    .pipe(z.string().min(2, "Enter your full name.").max(100, "Keep it under 100 characters.")),
  student_id: z.string().transform((v) => v.replace(/\s+/g, ""))
    .pipe(z.string().regex(/^[0-9][0-9-]{5,19}$/, "Enter your DIU student ID (digits and dashes, e.g. 221-15-1234).")),
  department: z.string().trim().min(2, "Enter your department.").max(60, "Keep it under 60 characters."),
  batch: z.string().trim().regex(/^[0-9]{1,3}$/, "Enter your batch number, e.g. 61."),
  expected_graduation: z.string().regex(MONTH_RE, "Pick the month you expect to graduate.")
    .refine((v) => {
      const y = Number(v.slice(0, 4));
      return y >= 2000 && y <= new Date().getFullYear() + 8;
    }, "Pick a realistic graduation month."),
  phone: z.string().trim().refine((v) => v === "" || normalizeBdPhone(v) !== null, "Enter a Bangladeshi mobile number, e.g. 01712345678.")
    .transform((v) => (v ? normalizeBdPhone(v)! : "")),
  university_email: z.string().trim().toLowerCase()
    .regex(/^[a-z0-9._%+-]+@diu\.edu\.bd$/, "Use your DIU email (ends with @diu.edu.bd)."),
  github_linkedin: z.string().trim().max(300, "Keep it under 300 characters.")
    .refine((v) => v === "" || /^https?:\/\/\S+$/.test(v), "Paste a full link starting with https://"),
  interests: z.array(z.enum(INTEREST_VALUES)).max(INTERESTS.length),
  bkash_number: bdPhone("Enter the bKash number you sent from, e.g. 01712345678."),
  bkash_trxid: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{8,12}$/, "TrxID is 8–12 letters and digits, from the bKash SMS."),
  fee_amount: z.coerce.number().int("Whole taka only.").min(1, "Enter the amount you sent.").max(100000, "That's too much."),
  consent: z.boolean().refine((v) => v, "Please agree to continue."),
});

/** The fixed fields an admin can correct after approval (admin_update_member). */
export const memberDetailsSchema = applicationSchema.pick({ student_id: true, department: true, batch: true, expected_graduation: true });
export type MemberDetailsInput = z.input<typeof memberDetailsSchema>;

/** What the form holds (before transforms). */
export type ApplicationInput = z.input<typeof applicationSchema>;
/** What the action stores (after transforms). */
export type ApplicationData = z.output<typeof applicationSchema>;
export type ApplicationField = keyof ApplicationInput;
export type FieldErrors = Partial<Record<ApplicationField, string>>;

/** "2027-06" -> "2027-06-01" (members.expected_graduation is the first of the month). */
export const monthToDate = (m: string) => `${m}-01`;
/** "2027-06-01" -> "2027-06" */
export const dateToMonth = (d: string | null | undefined) => (d ? d.slice(0, 7) : "");

export function firstErrors(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const k = issue.path[0] as ApplicationField | undefined;
    if (k && !out[k]) out[k] = issue.message;
  }
  return out;
}
