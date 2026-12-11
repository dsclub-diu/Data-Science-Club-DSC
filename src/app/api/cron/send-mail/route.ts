import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";
import { refreshCardsForTermDates } from "@/lib/id-card-server";
import { drainQueue } from "@/lib/mail-cron";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Send queued email. Called every 10 minutes by Supabase pg_cron + pg_net
 * (migration 016) and once a day by Vercel Cron as a backup. Needs CRON_SECRET.
 * Also redraws the ID cards of members whose committee term started or ended
 * since yesterday (Dhaka), so the position on the card follows term dates.
 */
async function handle(req: Request) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const mail = await drainQueue();
    const cards = await refreshCardsForTermDates().catch((e) => {
      console.error("[cron/cards]", e instanceof Error ? e.message : e);
      return [] as string[];
    });
    return NextResponse.json({ ...mail, cardsRegenerated: cards.length });
  } catch (e) {
    console.error("[cron/send-mail]", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
