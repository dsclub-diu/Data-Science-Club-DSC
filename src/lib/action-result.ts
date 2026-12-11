/** Result shape returned by server actions to client components (shown as toasts). */
export type ActionResult<T = undefined> = { ok: true; message?: string; data?: T } | { ok: false; message: string };

type DbError = { code?: string; message: string } | null | undefined;

/**
 * Turn a Supabase/Postgres error into something safe to show. Messages raised
 * by our own functions (RAISE EXCEPTION -> P0001) and trigger rules are written
 * for people, so they pass through; anything else gets a generic message.
 */
export function friendlyDbError(error: DbError, fallback = "Something went wrong. Please try again."): string {
  if (!error) return fallback;
  if (error.code === "P0001") return error.message;
  // Our triggers raise readable check_violations (e.g. holder limits); raw constraint errors don't.
  if (error.code === "23514") return /violates check constraint/.test(error.message) ? "One of the values isn't allowed." : error.message;
  if (error.code === "23505") return "That already exists.";
  if (error.code === "23503") return "That's still in use, so it can't be removed.";
  if (error.code === "42501") {
    return /row-level security/.test(error.message)
      ? "Not allowed: tier 1–2 positions and your own committee terms are super-admin only."
      : "You don't have permission to do that.";
  }
  return fallback;
}
