/** Membership constants and helpers without zod, safe to import from client components. */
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

/** "2027-06" -> "2027-06-01" (members.expected_graduation is the first of the month). */
export const monthToDate = (m: string) => `${m}-01`;
/** "2027-06-01" -> "2027-06" */
export const dateToMonth = (d: string | null | undefined) => (d ? d.slice(0, 7) : "");
