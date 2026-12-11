import "server-only";
import { createAdminClient } from "@/lib/supabase/server";

/** Append to audit_log as `actorId` (secret key; call after checking permissions). Never throws. */
export async function logAudit(actorId: string | null, action: string, details: Record<string, unknown> = {}, target?: { table?: string; id?: string }) {
  const { error } = await createAdminClient().rpc("log_audit_as", {
    p_actor: actorId, p_action: action, p_target_table: target?.table ?? null, p_target_id: target?.id ?? null, p_details: details,
  });
  if (error) console.error(`[audit] ${action} not logged:`, error.message);
}
