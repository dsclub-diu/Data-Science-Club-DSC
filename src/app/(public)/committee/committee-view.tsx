import Link from "next/link";
import { Users } from "lucide-react";
import { CommitteeTree } from "@/components/committee-tree";
import { getCommittee, getPastTerms } from "@/lib/committee";
import { cn } from "@/lib/utils";

/**
 * The committee page body. /committee renders the current term; /committee?term=X
 * is rewritten by middleware to /committee/term/X, so both are static (ISR)
 * instead of reading searchParams on every request.
 */
export async function CommitteeView({ term }: { term: string | null }) {
  const past = await getPastTerms();
  const selected = term && past.some((p) => p.term_label === term) ? term : null;
  const committee = await getCommittee(selected);

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-12">
      <header className="mb-8 text-center">
        <p className="font-heading text-sm font-medium tracking-widest text-brand-blue uppercase">
          Executive committee{committee.ok && committee.termLabel ? ` · ${committee.termLabel}` : ""}
        </p>
        <h1 className="mt-2 text-4xl font-bold md:text-5xl">{!selected ? "Meet the committee" : /committee/i.test(selected) ? selected : `The ${selected} committee`}</h1>
        <p className="mx-auto mt-3 max-w-xl text-muted-foreground">
          {selected ? "The students who ran the club that term." : "The students who run the Data Science Club. Tap anyone to learn more."}
        </p>
      </header>

      {past.length > 0 && (
        <nav aria-label="Committee terms" className="mb-10 flex justify-center">
          <ul className="glass flex max-w-full gap-1 overflow-x-auto rounded-xl p-1">
            <Tab href="/committee" active={!selected}>Current</Tab>
            {past.map((p) => (
              <Tab key={p.term_label} href={`/committee?term=${encodeURIComponent(p.term_label)}`} active={selected === p.term_label}>
                {p.term_label}
              </Tab>
            ))}
          </ul>
        </nav>
      )}

      {!committee.ok ? (
        <Notice>We couldn&apos;t load the committee right now. Please try again later.</Notice>
      ) : committee.count === 0 && !selected ? (
        <section className="glass mx-auto max-w-md rounded-3xl p-10 text-center">
          <Users className="mx-auto size-10 text-brand-green-ink" aria-hidden />
          <h2 className="mt-4 text-2xl font-bold">New committee coming soon</h2>
          <p className="mt-2 text-muted-foreground">
            The next executive committee will be announced here.{past.length > 0 && " Until then, meet the past committees above."}
          </p>
        </section>
      ) : committee.count === 0 ? (
        <Notice>No one is listed for this term.</Notice>
      ) : (
        <section className="glass rounded-3xl px-4 py-10 sm:px-8">
          <CommitteeTree rows={committee.rows} />
        </section>
      )}
    </main>
  );
}

function Tab({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <li>
      <Link
        href={href}
        scroll={false}
        aria-current={active ? "page" : undefined}
        className={cn(
          "block rounded-lg px-4 py-1.5 text-sm whitespace-nowrap transition-colors",
          active ? "bg-brand-green font-medium text-black" : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
        )}
      >
        {children}
      </Link>
    </li>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return <p className="glass mx-auto max-w-md rounded-2xl p-8 text-center text-muted-foreground">{children}</p>;
}
