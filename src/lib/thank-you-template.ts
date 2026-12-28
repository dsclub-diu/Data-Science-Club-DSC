/** Placeholders in the thank-you email. Client-safe (no imports). */
export const PLACEHOLDERS = ["name", "position", "committee_name", "member_code"] as const;
export type PlaceholderValues = Record<(typeof PLACEHOLDERS)[number], string>;

export const MAX_HTML_BYTES = 500 * 1024;
/** Gmail cuts messages off at about 102 KB. */
export const GMAIL_CLIP_BYTES = 100 * 1024;

const TOKEN = /\{\{\s*([^{}]*?)\s*\}\}/g;
const isKnown = (k: string): k is keyof PlaceholderValues => (PLACEHOLDERS as readonly string[]).includes(k);
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Fill in {{placeholders}}. `html`: escape the values (subjects and plain text are not HTML). Unknown ones stay as typed. */
export function fillTemplate(template: string, values: PlaceholderValues, { html }: { html: boolean }): string {
  return template.replace(TOKEN, (whole, key: string) => {
    const k = key.toLowerCase();
    if (!isKnown(k)) return whole;
    const v = values[k].replace(/\s+/g, " ").trim();
    return html ? escapeHtml(v) : v;
  });
}

const tokens = (s: string) => [...s.matchAll(TOKEN)].map((m) => m[1]!);
/** Placeholders we don't support, as typed (e.g. "{{fullname}}"). */
export const unknownPlaceholders = (...parts: string[]) => [...new Set(parts.flatMap(tokens).filter((k) => !isKnown(k.toLowerCase())))].map((k) => `{{${k}}}`);
export const usesPlaceholder = (key: keyof PlaceholderValues, ...parts: string[]) => parts.flatMap(tokens).some((k) => k.toLowerCase() === key);
