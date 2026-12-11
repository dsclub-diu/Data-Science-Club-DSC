import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { CARD_BUCKET, cardPath, ensureCard } from "@/lib/id-card-server";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** The signed-in member's own card. Regenerated first if any input changed. */
export async function GET(req: Request) {
  const { user } = await getSession();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    if (!(await ensureCard(user.id))) return NextResponse.json({ error: "no card" }, { status: 404 });
  } catch (e) {
    console.error("[id-card] ensure failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "card unavailable" }, { status: 503 });
  }
  // Read with the member's own session: Storage RLS only allows their folder.
  const supabase = await createClient();
  const { data, error } = await supabase.storage.from(CARD_BUCKET).download(cardPath(user.id));
  if (error || !data) return NextResponse.json({ error: "not found" }, { status: 404 });
  const download = new URL(req.url).searchParams.has("download");
  return new NextResponse(data, {
    headers: {
      "content-type": "image/png",
      "cache-control": "private, no-store",
      ...(download ? { "content-disposition": 'attachment; filename="DSC-ID-card.png"' } : {}),
    },
  });
}
