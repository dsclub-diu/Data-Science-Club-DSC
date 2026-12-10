import { redirect } from "next/navigation";
import { SignInButton } from "@/components/sign-in-button";
import { getSession } from "@/lib/auth";
import { safeNextPath } from "@/lib/permissions";

export const metadata = { title: "Join" };

export default async function JoinPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  const target = safeNextPath(next);
  const { user } = await getSession();
  if (user) redirect(target);

  return (
    <main className="mx-auto flex min-h-[70vh] max-w-md items-center px-4">
      <section className="glass w-full rounded-2xl p-8 text-center">
        <h1 className="text-3xl font-bold">Join DSC</h1>
        <p className="mt-2 text-muted-foreground">
          Sign in with your Google account to become a member or access your dashboard.
        </p>
        <div className="mt-6 flex justify-center">
          <SignInButton next={target} size="lg" />
        </div>
      </section>
    </main>
  );
}
