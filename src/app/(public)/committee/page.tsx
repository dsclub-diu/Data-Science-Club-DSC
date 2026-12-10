import { CommitteeCard } from "@/components/committee-card";
import { getCurrentCommittee } from "@/lib/committee";

export const metadata = {
  title: "Committee",
  description: "Meet the executive committee of the Data Science Club, DIU.",
};

export default async function CommitteePage() {
  const committee = await getCurrentCommittee();

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-12">
      <header className="mb-10 text-center">
        <p className="font-heading text-sm font-medium tracking-widest text-brand-blue uppercase">
          Executive committee{committee.ok && committee.termLabel ? ` · ${committee.termLabel}` : ""}
        </p>
        <h1 className="mt-2 text-4xl font-bold md:text-5xl">Meet the committee</h1>
        <p className="mx-auto mt-3 max-w-xl text-muted-foreground">
          The students who run the Data Science Club.
        </p>
      </header>

      {!committee.ok ? (
        <Notice>We couldn&apos;t load the committee right now. Please try again later.</Notice>
      ) : committee.count === 0 ? (
        <Notice>The committee for this term hasn&apos;t been announced yet.</Notice>
      ) : (
        <div className="space-y-10">
          {committee.tiers.map(({ tier, members }) => (
            <section key={tier} aria-label={tierLabel(tier, members)}>
              <ul className="flex flex-wrap justify-center gap-5">
                {members.map((m) => (
                  <CommitteeCard key={m.term_id} member={m} featured={tier <= 2} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </main>
  );
}

/** Accessible name for a tier row, from the positions in it. */
function tierLabel(tier: number, members: { position_name: string }[]) {
  const names = [...new Set(members.map((m) => m.position_name))];
  return names.length <= 3 ? names.join(", ") : `Tier ${tier} positions`;
}

function Notice({ children }: { children: React.ReactNode }) {
  return <p className="glass mx-auto max-w-md rounded-2xl p-8 text-center text-muted-foreground">{children}</p>;
}
