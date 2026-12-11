import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { revalidatePublic } from "@/lib/public-cache";

export const dynamic = "force-dynamic";

/**
 * e2e only (tests/e2e/lib.mjs): the specs change the database directly, so they
 * purge the static public pages after each write. Exists only when the e2e
 * runner started the app (E2E_DIST_DIR is set, validated in next.config.ts);
 * 404 everywhere else.
 */
export async function POST() {
  if (!process.env.E2E_DIST_DIR) return new NextResponse(null, { status: 404 });
  revalidatePublic("events", "gallery", "committee", "announcements", "home");
  revalidatePath("/", "layout");
  return NextResponse.json({ ok: true });
}
