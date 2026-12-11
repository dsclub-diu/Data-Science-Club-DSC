import { Megaphone } from "lucide-react";
import { AnnouncementList } from "@/components/announcement-list";
import { getAnnouncements } from "@/lib/announcements";
import { getSession } from "@/lib/auth";

export const metadata = { title: "Announcements", description: "News from the Data Science Club, DIU." };

export default async function Page() {
  const [items, { user }] = await Promise.all([getAnnouncements(100), getSession()]);
  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-10">
      <header className="glass rounded-2xl p-6 md:p-8">
        <h1 className="text-3xl font-bold">Announcements</h1>
        <p className="mt-2 text-muted-foreground">
          News from the club.{!user && " Members see a few extra posts after signing in."}
        </p>
      </header>
      {items.length === 0 ? (
        <section className="glass grid place-items-center rounded-2xl p-12 text-center">
          <Megaphone className="size-10 text-muted-foreground" aria-hidden />
          <h2 className="mt-3 text-lg font-semibold">Nothing yet</h2>
          <p className="text-sm text-muted-foreground">Announcements will show up here.</p>
        </section>
      ) : <AnnouncementList items={items} />}
    </main>
  );
}
