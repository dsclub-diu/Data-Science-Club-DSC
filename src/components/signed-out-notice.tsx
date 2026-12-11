"use client";

import { useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { SIGNED_OUT_MESSAGES, type SignedOutReason } from "@/lib/session-policy";

/**
 * One-off notices carried in the URL, shown once and then dropped from it:
 *   ?signed_out=idle|expired  signed out for inactivity / session expired
 *   ?signin=1                 a page needed sign-in (the ?next= stays, so "Sign in" returns there)
 *   ?denied=1 (home only)     a members-only page; no redirect to /join, just the Join Us button
 */
export function SignedOutNotice() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const reason = params.get("signed_out");
  const signin = params.get("signin") === "1";
  const denied = pathname === "/" && params.get("denied") === "1";

  useEffect(() => {
    const known = !!reason && reason in SIGNED_OUT_MESSAGES;
    if (!known && !signin && !denied) return;
    if (known) toast.info(SIGNED_OUT_MESSAGES[reason as SignedOutReason], { id: "signed-out", duration: 8000 });
    else if (signin) toast.info("Sign in to open that page.", { id: "signin", duration: 8000 });
    else toast.info("That page is for club members. Use Join Us to apply.", { id: "denied", duration: 8000 });
    const rest = new URLSearchParams(params);
    rest.delete("signed_out"); rest.delete("signin");
    if (denied) rest.delete("denied");
    router.replace(rest.size ? `${pathname}?${rest}` : pathname, { scroll: false });
  }, [reason, signin, denied, params, pathname, router]);

  return null;
}
