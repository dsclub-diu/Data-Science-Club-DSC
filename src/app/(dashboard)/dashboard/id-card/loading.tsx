import { CardSkeleton } from "./card-skeleton";

export default function Loading() {
  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-10" aria-busy="true">
      <section className="glass rounded-2xl p-6 md:p-8">
        <div className="h-8 w-36 animate-pulse rounded-lg bg-muted motion-reduce:animate-none" />
        <div className="mt-3 h-4 w-full max-w-lg animate-pulse rounded bg-muted motion-reduce:animate-none" />
        <CardSkeleton />
      </section>
    </main>
  );
}
