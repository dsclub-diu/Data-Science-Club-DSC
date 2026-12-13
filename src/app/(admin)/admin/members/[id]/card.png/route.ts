import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { CARD_BUCKET, cardPath, ensureCard } from "@/lib/id-card-server";
import { can } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f-]{36}$/i;

/** Any member's ID card (the same PNG that is emailed), for people with members.view. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, access } = await getSession();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!can(access, "members.view")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  try {
    if (!(await ensureCard(id))) return NextResponse.json({ error: "no card" }, { status: 404 });
  } catch (e) {
    console.error("[admin/id-card] ensure failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "card unavailable" }, { status: 503 });
  }
  // Secret key: permission checked above; Storage RLS only lets members read their own folder.
  const admin = createAdminClient();
  const { data, error } = await admin.storage.from(CARD_BUCKET).download(cardPath(id));
  if (error || !data) return NextResponse.json({ error: "not found" }, { status: 404 });
  let name = "DSC-ID-card.png";
  if (new URL(req.url).searchParams.has("download")) {
    const { data: m } = await admin.from("members").select("member_code").eq("id", id).maybeSingle();
    if (m?.member_code) name = `DSC-ID-${m.member_code}.png`;
  }
  return new NextResponse(data, {
    headers: {
      "content-type": "image/png",
      "cache-control": "private, no-store",
      ...(new URL(req.url).searchParams.has("download") ? { "content-disposition": `attachment; filename="${name}"` } : {}),
    },
  });
}
