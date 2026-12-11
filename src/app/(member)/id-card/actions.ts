"use server";

import { getSession } from "@/lib/auth";
import type { ActionResult } from "@/lib/action-result";
import { emailCard, recentCardEmails } from "@/lib/id-card-server";

export async function emailMyCard(): Promise<ActionResult> {
  const { user } = await getSession();
  if (!user?.email) return { ok: false, message: "Please sign in again." };
  if ((await recentCardEmails(user.email)) > 0) {
    return { ok: false, message: "We just sent it. Check your inbox (and spam) before asking again." };
  }
  try {
    const ok = await emailCard(user.id, "You asked for a copy of your ID card.");
    return ok ? { ok: true, message: `Queued. It'll arrive at ${user.email} within a few minutes.` } : { ok: false, message: "You don't have an ID card yet." };
  } catch (e) {
    console.error("[id-card] email failed:", e instanceof Error ? e.message : e);
    return { ok: false, message: "Couldn't send it right now. Please try again later." };
  }
}
