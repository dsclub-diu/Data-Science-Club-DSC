/** Profile constants without zod, safe for client components. */
export const VISIBILITY = [
  { key: "show_department", label: "Department", hint: "Shown by default." },
  { key: "show_batch", label: "Batch", hint: "Shown by default." },
  { key: "show_email", label: "Email address", hint: "Your Google sign-in email." },
  { key: "show_linkedin", label: "GitHub / LinkedIn link", hint: "From your membership details." },
  { key: "show_phone", label: "Phone number", hint: "Think twice: this is public." },
] as const;
export type VisibilityKey = (typeof VISIBILITY)[number]["key"];

export const AVATAR_MAX_PX = 512;
