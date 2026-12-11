/** Server component (no JS shipped): used by every loading.tsx. */
/** Generic page skeleton used by loading.tsx files (header panel + a few cards). */
export function PageSkeleton({ cards = 3, width = "max-w-6xl" }: { cards?: number; width?: string }) {
  return (
    <main className={`mx-auto w-full ${width} space-y-6 px-4 py-10`} aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading…</span>
      <div className="glass animate-pulse rounded-2xl p-6 md:p-8 motion-reduce:animate-none">
        <div className="h-8 w-48 rounded-lg bg-muted" />
        <div className="mt-4 h-4 w-full max-w-md rounded bg-muted" />
      </div>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: cards }, (_, i) => (
          <div key={i} className="glass h-40 animate-pulse rounded-2xl p-5 motion-reduce:animate-none">
            <div className="h-4 w-24 rounded bg-muted" /><div className="mt-4 h-5 w-3/4 rounded bg-muted" /><div className="mt-3 h-4 w-1/2 rounded bg-muted" />
          </div>
        ))}
      </div>
    </main>
  );
}
