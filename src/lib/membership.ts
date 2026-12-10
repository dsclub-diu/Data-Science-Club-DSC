/**
 * Membership application: shared constants and validation (pure; used by the
 * form and the server action). The database enforces the same limits.
 */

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
const INTEREST_SET = new Set<string>(INTERESTS.map((i) => i.value));

/** Suggestions only; any department can be typed. */
export const DEPARTMENTS = [
  "CSE", "SWE", "CIS", "MCT", "ITM", "EEE", "Civil Engineering", "Textile Engineering",
  "Architecture", "BBA", "English", "Law", "JMC", "Pharmacy", "NFE", "Public Health",
];

export const MOTIVATION_MIN = 10;
export const MOTIVATION_MAX = 1000;

export type ApplicationValues = {
  full_name: string;
  student_id: string;
  department: string;
  batch: string;
  phone: string;
  motivation: string;
  interests: string[];
  accepted_rules: boolean;
};
export type ApplicationField = keyof ApplicationValues;
export type FieldErrors = Partial<Record<ApplicationField, string>>;

export function readApplication(form: FormData): ApplicationValues {
  const str = (k: string) => String(form.get(k) ?? "").trim();
  return {
    full_name: str("full_name").replace(/\s+/g, " "),
    student_id: str("student_id").replace(/\s+/g, ""),
    department: str("department").replace(/\s+/g, " "),
    batch: str("batch"),
    phone: str("phone"),
    motivation: str("motivation"),
    interests: form.getAll("interests").map(String).filter((v) => INTEREST_SET.has(v)),
    accepted_rules: form.get("accepted_rules") === "on",
  };
}

/** Bangladeshi mobile number -> "01XXXXXXXXX", or null if it isn't one. */
export function normalizeBdPhone(raw: string): string | null {
  const digits = raw.replace(/[\s\-()]/g, "");
  const m = /^(?:\+?880|0)?(1[3-9]\d{8})$/.exec(digits);
  return m ? `0${m[1]}` : null;
}

export function validateApplication(v: ApplicationValues): FieldErrors {
  const e: FieldErrors = {};
  if (v.full_name.length < 2 || v.full_name.length > 100) e.full_name = "Enter your full name.";
  if (!/^[0-9][0-9-]{5,19}$/.test(v.student_id)) e.student_id = "Enter your DIU student ID (digits and dashes, e.g. 221-15-1234).";
  if (v.department.length < 2 || v.department.length > 60) e.department = "Enter your department.";
  if (!/^[0-9]{1,3}$/.test(v.batch)) e.batch = "Enter your batch number, e.g. 61.";
  if (v.phone && !normalizeBdPhone(v.phone)) e.phone = "Enter a Bangladeshi mobile number, e.g. 01712345678.";
  if (v.motivation.length < MOTIVATION_MIN) e.motivation = `Tell us a little more (at least ${MOTIVATION_MIN} characters).`;
  else if (v.motivation.length > MOTIVATION_MAX) e.motivation = `Keep it under ${MOTIVATION_MAX} characters.`;
  if (!v.accepted_rules) e.accepted_rules = "Please accept the club's code of conduct.";
  return e;
}
