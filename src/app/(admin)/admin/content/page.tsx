import Link from "next/link";
import { BookOpen, Megaphone } from "lucide-react";
import { EventEditor, type AdminEvent } from "@/components/admin/event-editor";
import { GalleryManager, type AdminAlbum, type AdminPhoto } from "@/components/admin/gallery-manager";
import { HomeBlocksEditor } from "@/components/admin/home-blocks-editor";
import { requireRoute } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata = { title: "Content" };

type Tab = "events" | "gallery" | "home" | "moderation";

export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string; album?: string }> }) {
  const { access } = await requireRoute("/admin/content");
  const sp = await searchParams;
  const tabs: { id: Tab; label: string }[] = [
    ...(can(access, "events.manage") ? [{ id: "events" as const, label: "Events" }] : []),
    ...(can(access, "gallery.manage") ? [{ id: "gallery" as const, label: "Gallery" }] : []),
    ...(can(access, "events.manage") ? [{ id: "home" as const, label: "Home page text" }] : []),
    ...(can(access, "announcements.moderate") || can(access, "resources.moderate") ? [{ id: "moderation" as const, label: "Moderation" }] : []),
  ];
  const tab = tabs.find((t) => t.id === sp.tab)?.id ?? tabs[0]?.id ?? "moderation";
  const supabase = await createClient();

  let body: React.ReactNode = null;
  if (tab === "events") {
    const { data, error } = await supabase.from("events")
      .select("id, slug, title, summary, description, starts_at, ends_at, location, online_url, registration_url, cover_image_url, all_day, status")
      .order("starts_at", { ascending: false }).limit(200);
    if (error) throw new Error(`[admin/content] events failed: ${error.message}`);
    body = <EventEditor events={(data ?? []) as AdminEvent[]} />;
  } else if (tab === "gallery") {
    const [{ data: albums, error }, { data: counts }, { data: events }] = await Promise.all([
      supabase.from("gallery_albums").select("id, slug, title, description, event_id, taken_on, status").order("created_at", { ascending: false }),
      supabase.from("gallery_photos").select("album_id"),
      supabase.from("events").select("id, title").order("starts_at", { ascending: false }).limit(100),
    ]);
    if (error) throw new Error(`[admin/content] albums failed: ${error.message}`);
    const n = new Map<string, number>();
    for (const c of counts ?? []) n.set(c.album_id, (n.get(c.album_id) ?? 0) + 1);
    const list = (albums ?? []).map((a) => ({ ...a, photo_count: n.get(a.id) ?? 0 })) as AdminAlbum[];
    const selected = list.find((a) => a.id === sp.album) ?? null;
    const { data: photos } = selected
      ? await supabase.from("gallery_photos").select("id, image_url, alt, caption, sort_order").eq("album_id", selected.id).order("sort_order").order("created_at")
      : { data: [] };
    body = <GalleryManager albums={list} selected={selected} photos={(photos ?? []) as AdminPhoto[]} events={(events ?? []) as { id: string; title: string }[]} />;
  } else if (tab === "home") {
    const { data, error } = await supabase.from("home_blocks").select("id, title, body").order("id");
    if (error) throw new Error(`[admin/content] blocks failed: ${error.message}`);
    body = <HomeBlocksEditor blocks={data ?? []} />;
  } else {
    body = (
      <div className="grid gap-4 sm:grid-cols-2">
        {can(access, "announcements.moderate") && (
          <Link href="/dashboard/announce" className="glass rounded-2xl p-6 hover:ring-1 hover:ring-brand-green/50">
            <Megaphone className="size-6 text-brand-blue" aria-hidden /><h2 className="mt-3 font-semibold">Announcements</h2>
            <p className="text-sm text-muted-foreground">Edit, hide or delete any announcement.</p>
          </Link>
        )}
        {can(access, "resources.moderate") && (
          <Link href="/dashboard/moderation" className="glass rounded-2xl p-6 hover:ring-1 hover:ring-brand-green/50">
            <BookOpen className="size-6 text-brand-blue" aria-hidden /><h2 className="mt-3 font-semibold">Resources</h2>
            <p className="text-sm text-muted-foreground">Approve links members share.</p>
          </Link>
        )}
      </div>
    );
  }

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-8">
      <header className="glass rounded-2xl p-6">
        <h1 className="text-3xl font-bold">Content</h1>
        <p className="mt-1 text-muted-foreground">Events, gallery and the home page. Changes show on the public site straight away.</p>
      </header>
      {tabs.length > 1 && (
        <nav aria-label="Content sections" className="glass inline-flex flex-wrap gap-1 rounded-xl p-1">
          {tabs.map((t) => (
            <Link key={t.id} href={`/admin/content?tab=${t.id}`} aria-current={t.id === tab ? "page" : undefined}
              className={cn("rounded-lg px-3 py-1.5 text-sm font-medium", t.id === tab ? "bg-brand-green text-black" : "text-muted-foreground hover:text-foreground")}>{t.label}</Link>
          ))}
        </nav>
      )}
      {body}
    </main>
  );
}
