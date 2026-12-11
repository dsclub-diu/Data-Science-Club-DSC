import { NextResponse } from "next/server";
import { logAudit } from "@/lib/audit-server";
import { getSession } from "@/lib/auth";
import { MEMBER_STATUSES } from "@/lib/membership";
import { can } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** Spreadsheet-safe CSV cell (quotes, and no formula injection). */
const cell = (v: unknown) => {
  let s = v == null ? "" : Array.isArray(v) ? v.join("; ") : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** /admin/members/export?status=&q=&ids=a,b — needs members.export. Secret key after the check. */
export async function GET(req: Request) {
  const { user, access } = await getSession();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!can(access, "members.export")) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  const q = url.searchParams.get("q")?.trim().toLowerCase() ?? "";
  const only = url.searchParams.get("ids")?.split(",").filter((s) => /^[0-9a-f-]{36}$/i.test(s)) ?? [];

  const admin = createAdminClient();
  let query = admin.from("members")
    .select("id, member_code, student_id, department, batch, expected_graduation, phone, university_email, github_linkedin, interests, status, fee_amount, bkash_number, bkash_trxid, payment_verified_at, approved_at, created_at")
    .order("created_at", { ascending: false })
    .limit(10000);
  if (status && (MEMBER_STATUSES as readonly string[]).includes(status)) query = query.eq("status", status);
  if (only.length) query = query.in("id", only);
  const { data: members, error } = await query;
  if (error) return NextResponse.json({ error: "export failed" }, { status: 500 });
  const { data: profiles } = await admin.from("profiles").select("id, full_name, email").in("id", (members ?? []).map((m) => m.id));
  const byId = new Map((profiles ?? []).map((p) => [p.id, p]));

  const rows = (members ?? []).map((m) => ({ ...m, full_name: byId.get(m.id)?.full_name ?? "", email: byId.get(m.id)?.email ?? "" }))
    .filter((m) => !q || [m.full_name, m.email, m.student_id, m.member_code, m.university_email, m.bkash_trxid].some((v) => String(v ?? "").toLowerCase().includes(q)));

  const cols = ["member_code", "full_name", "email", "university_email", "student_id", "department", "batch", "expected_graduation", "status", "phone", "github_linkedin", "interests", "fee_amount", "bkash_number", "bkash_trxid", "payment_verified_at", "approved_at", "created_at"] as const;
  const csv = "﻿" + [cols.join(","), ...rows.map((r) => cols.map((c) => cell(r[c as keyof typeof r])).join(","))].join("\r\n") + "\r\n";

  await logAudit(user.id, "members.export", { count: rows.length, status, q: q || null, ids: only.length || null });
  const stamp = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());
  return new NextResponse(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="dsc-members-${status ?? "all"}-${stamp}.csv"`,
      "cache-control": "private, no-store",
    },
  });
}
