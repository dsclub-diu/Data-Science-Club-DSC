import "server-only";
import { createClient } from "@/lib/supabase/server";

export type Application = {
  id: string;
  status: "pending" | "approved" | "rejected" | "withdrawn";
  motivation: string;
  interests: string[];
  review_note: string | null;
  created_at: string;
  reviewed_at: string | null;
};

/** The signed-in user's most recent application (RLS: own rows only for non-reviewers). */
export async function getMyLatestApplication(userId: string): Promise<Application | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("membership_applications")
    .select("id, status, motivation, interests, review_note, created_at, reviewed_at")
    .eq("member_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`[membership] load failed: ${error.message}`);
  return data as Application | null;
}
