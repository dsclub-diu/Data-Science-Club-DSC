import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";
import { drainQueue } from "@/lib/mail-cron";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Vercel Cron (every 10 minutes): send queued email. Needs CRON_SECRET. */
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
