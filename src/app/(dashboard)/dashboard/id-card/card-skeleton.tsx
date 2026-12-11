/** Card-shaped placeholder (same 1012×638 ratio) so nothing jumps when the card arrives. */
export function CardSkeleton() {
  return (
    <div className="mt-6 aspect-[1012/638] w-full animate-pulse rounded-2xl border border-border/60 bg-muted/50 p-[4%] motion-reduce:animate-none" aria-busy="true">
      <span className="sr-only">Loading your ID card…</span>
      <div className="flex h-full gap-[5%]">
        <div className="aspect-square h-1/2 rounded-xl bg-muted" />
        <div className="flex-1 space-y-[4%] pt-[2%]">
          <div className="h-[9%] w-2/3 rounded bg-muted" /><div className="h-[6%] w-1/2 rounded bg-muted" /><div className="h-[6%] w-1/3 rounded bg-muted" />
        </div>
        <div className="aspect-square h-[38%] self-end rounded-lg bg-muted" />
      </div>
    </div>
  );
}
