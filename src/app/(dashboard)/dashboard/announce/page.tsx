import type { Segment } from "@/components/ec/audience-picker";
import { AnnouncementManager } from "@/components/ec/announcement-manager";
import { ANNOUNCEMENT_COLUMNS, type Announcement } from "@/lib/announcements";
import { requireRoute } from "@/lib/auth";
import { can, canAny } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Announcements" };

export default async function Page() {
  const { user, access } = await requireRoute("/dashboard/announce");
  const supabase = await createClient();
  const canEmail = canAny(access, ["messages.send_all", "messages.send_segment"]);
  const [{ data, error }, segs] = await Promise.all([
    // RLS: moderators see everything, posters see published posts and their own.
    supabase.from("announcement_feed").select(ANNOUNCEMENT_COLUMNS).order("pinned", { ascending: false }).order("published_at", { ascending: false }).limit(100),
    canEmail ? supabase.rpc("member_segments") : Promise.resolve({ data: [] }),
  ]);
  if (error) throw new Error(`[ec/announce] load failed: ${error.message}`);

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-10">
      <header className="glass rounded-2xl p-6 md:p-8">
        <h1 className="text-3xl font-bold">Announcements</h1>
        <p className="mt-2 text-muted-foreground">
          Posts appear on the home page and on /announcements straight away. Members-only posts are shown to signed-in active members.
          {can(access, "announcements.moderate") ? " You can edit, hide or delete any post." : " You can edit or delete your own posts."}
        </p>
      </header>
      <AnnouncementManager
        items={(data ?? []) as Announcement[]}
        userId={user.id}
        canModerate={can(access, "announcements.moderate")}
        canEmail={canEmail}
        canEmailAll={can(access, "messages.send_all")}
        segments={((segs.data ?? []) as Segment[]).map((s) => ({ ...s, n: Number(s.n) }))}
      />
    </main>
  );
}
