"use client";

import dynamic from "next/dynamic";
import { PrefetchLink } from "@/components/prefetch-link";
import { useSessionView } from "@/components/session-provider";
import { SignInButton } from "@/components/sign-in-button";
import { ctaFor } from "@/lib/session-view";

// Signed-in only: not shipped to anonymous visitors' first load.
const IdleGuard = dynamic(() => import("@/components/idle-guard").then((m) => m.IdleGuard), { ssr: false });
const AccountPlaceholder = () => <span aria-hidden className="size-10 shrink-0 animate-pulse rounded-full bg-foreground/10" data-testid="account-placeholder" />;
// The avatar menu (Radix dropdown + scroll lock) is only fetched for signed-in visitors.
const UserMenu = dynamic(() => import("@/components/user-menu").then((m) => m.UserMenu), { ssr: false, loading: AccountPlaceholder });
const PhotoChoicePrompt = dynamic(() => import("@/components/profile/photo-choice-prompt").then((m) => m.PhotoChoicePrompt), { ssr: false });

/** Navbar account slot: avatar menu, Sign in (md+; phones get it in the drawer), or a placeholder while unknown. */
export function NavAccount() {
  const view = useSessionView();
  if (view === null) return <AccountPlaceholder />;
  if (!view.signedIn) return <SignInButton label="Sign in" className="hidden md:inline-flex" />;
  return <UserMenu name={view.name} email={view.email} avatarUrl={view.avatar} dashboard={view.dashboard} adminHref={view.adminHref} />;
}

/** Join Us / View application / Dashboard link for the current visitor (static pages can't know it on the server). */
export function CtaLink({ className, before, after }: { className?: string; before?: React.ReactNode; after?: React.ReactNode }) {
  const cta = ctaFor(useSessionView());
  return <PrefetchLink href={cta.href} className={className}>{before}{cta.label}{after}</PrefetchLink>;
}

/** Idle sign-out and the one-time photo choice, for signed-in visitors. */
export function SessionExtras() {
  const view = useSessionView();
  if (!view?.signedIn) return null;
  return (
    <>
      <IdleGuard timeoutMinutes={view.idleMinutes} />
      {view.pendingPhoto && <PhotoChoicePrompt name={view.name} current={view.pendingPhoto.current} club={view.pendingPhoto.club} />}
    </>
  );
}
