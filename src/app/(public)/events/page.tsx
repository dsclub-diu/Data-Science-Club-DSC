import { EventCard } from "@/components/event-card";
import { getEvents } from "@/lib/events";

export const metadata = {
  title: "Events",
  description: "Workshops, talks, competitions and meetups from the Data Science Club, DIU.",
};

// Static, refreshed at most every 5 min; edits call revalidatePublic() (src/lib/public-cache.ts).
export const revalidate = 300;

export default async function EventsPage() {
  const now = new Date();
  const events = await getEvents();

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-12">
      <header className="mb-10 text-center">
        <p className="font-heading text-sm font-medium tracking-widest text-brand-blue uppercase">Events</p>
        <h1 className="mt-2 text-4xl font-bold md:text-5xl">Learn, build, compete</h1>
        <p className="mx-auto mt-3 max-w-xl text-muted-foreground">
          Workshops, talks, competitions and meetups. Times are in Dhaka time.
        </p>
      </header>

      {!events.ok ? (
        <Notice>We couldn&apos;t load events right now. Please try again later.</Notice>
      ) : (
        <div className="space-y-12">
          <section aria-labelledby="upcoming-heading">
            <h2 id="upcoming-heading" className="mb-4 text-2xl font-semibold">Upcoming</h2>
            {events.upcoming.length === 0 ? (
              <Notice>No upcoming events yet. Check back soon.</Notice>
            ) : (
              <ul className="space-y-4">
                {events.upcoming.map((e) => <EventCard key={e.id} event={e} now={now} />)}
              </ul>
            )}
          </section>

          {events.past.length > 0 && (
            <section id="past" aria-labelledby="past-heading" className="scroll-mt-24">
              <h2 id="past-heading" className="mb-4 text-2xl font-semibold">Past events</h2>
              <ul className="space-y-4">
                {events.past.map((e) => <EventCard key={e.id} event={e} now={now} past />)}
              </ul>
            </section>
          )}
        </div>
      )}
    </main>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return <p className="glass rounded-2xl p-8 text-center text-muted-foreground">{children}</p>;
}
