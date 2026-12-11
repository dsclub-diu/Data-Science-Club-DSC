import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";
import { drainQueue } from "@/lib/mail-cron";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Send queued email. Called every 10 minutes by Supabase pg_cron + pg_net
 * (migration 016) and once a day by Vercel Cron as a backup. Needs CRON_SECRET.
 */
async function handle(req: Request) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    return NextResponse.json(await drainQueue());
  } catch (e) {
    console.error("[cron/send-mail]", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
