import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function AuthErrorPage() {
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <div className="glass rounded-2xl p-8">
        <h1 className="text-2xl font-semibold">Sign-in failed</h1>
        <p className="mt-2 text-muted-foreground">
          We couldn&apos;t complete Google sign-in. The link may have expired. Please try again.
        </p>
        <Button asChild className="mt-6">
          <Link href="/join">Back to sign in</Link>
        </Button>
      </div>
    </main>
  );
}
