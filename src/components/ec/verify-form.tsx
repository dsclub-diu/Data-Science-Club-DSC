import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Plain GET form: works without JS; /dashboard/verify?code=… redirects to /dashboard/verify/<code>. */
export function VerifyForm({ defaultValue = "" }: { defaultValue?: string }) {
  return (
    <form action="/dashboard/verify" method="get" className="flex flex-col gap-2 sm:flex-row" role="search">
      <label htmlFor="verify-code" className="sr-only">Verification code</label>
      <input
        id="verify-code"
        name="code"
        required
        defaultValue={defaultValue}
        maxLength={40}
        autoComplete="off"
        spellCheck={false}
        placeholder="16-character code from the card's QR"
        className="w-full rounded-lg border border-input bg-background/60 px-3 py-2 font-mono text-sm uppercase outline-none placeholder:font-sans placeholder:normal-case placeholder:text-muted-foreground/70 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40"
      />
      <Button type="submit"><Search aria-hidden /> Verify</Button>
    </form>
  );
}
