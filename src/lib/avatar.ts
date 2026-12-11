/**
 * The photo shown for the signed-in person (navbar, dashboard, profile). The
 * profile's avatar_url is derived in the database (migrations 023/024):
 * the committee photo if one was uploaded, else the Google photo, kept current at
 * every sign-in. The Google photo from the session's user_metadata is only a
 * fallback for when the profile has none (or couldn't be read).
 */
type Meta = Record<string, unknown> | null | undefined;

const httpUrl = (v: unknown) => (typeof v === "string" && /^https?:\/\//.test(v.trim()) ? v.trim() : null);

/** Same rule as public.google_photo_of(): avatar_url, else picture; blanks skipped. */
export const googlePhotoOf = (meta: Meta) => httpUrl(meta?.avatar_url) ?? httpUrl(meta?.picture);

export function displayAvatar(
  profile: { avatar_url: string | null } | null | undefined,
  user: { user_metadata?: Meta } | null | undefined,
): string | null {
  return httpUrl(profile?.avatar_url) ?? googlePhotoOf(user?.user_metadata);
}
