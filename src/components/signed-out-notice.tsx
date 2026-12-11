"use client";

import { useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { SIGNED_OUT_MESSAGES, type SignedOutReason } from "@/lib/session-policy";

/** Shows "Signed out for inactivity" (or session expired) once, then drops the ?signed_out= param. */
export function SignedOutNotice() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const reason = params.get("signed_out");

  useEffect(() => {
    if (!reason || !(reason in SIGNED_OUT_MESSAGES)) return;
    toast.info(SIGNED_OUT_MESSAGES[reason as SignedOutReason], { id: "signed-out", duration: 8000 });
    const rest = new URLSearchParams(params);
    rest.delete("signed_out");
    router.replace(rest.size ? `${pathname}?${rest}` : pathname, { scroll: false });
  }, [reason, params, pathname, router]);

  return null;
}
