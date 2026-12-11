/** Client-safe copy of the audience shape (validated by audienceSchema in bulk-email.ts). */
export type Audience =
  | { scope: "all"; includeAlumni?: boolean }
  | { scope: "segment"; department?: string; batch?: string; includeAlumni?: boolean };
