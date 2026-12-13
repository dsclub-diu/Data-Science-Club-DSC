"use client";

import { useEffect } from "react";
import { markApprovalsSeen } from "@/app/(dashboard)/dashboard/approvals/actions";
import { clearApprovalsBadge } from "@/components/session-provider";

/** Mounted on /dashboard/approvals: clears the Approvals badge for everyone (server) and in this tab. */
export function ApprovalsSeen() {
  useEffect(() => {
    clearApprovalsBadge();
    markApprovalsSeen().then((r) => { if (r.ok) clearApprovalsBadge(); }).catch(() => {});
  }, []);
  return null;
}
