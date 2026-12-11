// Seeds the stand-in with test people (ids 00000000-…-0000000000NN). Run after pgrest.mjs is up.
// 1 super admin · 2 General Secretary · 3 signed in, no application · 4/5 pending · 6 rejected
// 7 active member · 8 alumni · 9 President · 10 PR Secretary · 11 Treasurer · 12 suspended
const MOCK = process.env.MOCK ?? "http://127.0.0.1:54329";
const sql = async (s, params = []) => {
  const r = await fetch(`${MOCK}/__sql`, { method: "POST", body: JSON.stringify({ sql: s, params }) });
  const j = await r.json(); if (!r.ok) throw new Error(`${j.message}\n${s}`); return j;
};
const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const people = [
  [1, "sam@x.test", "Samira Haque"],        // super admin
  [2, "gs@x.test", "Rakib Hasan"],          // General Secretary: approve/edit/view
  [3, "new@x.test", "Nadia Karim"],         // signed in, no application
  [4, "pending@x.test", "Pavel Roy"],       // pending, unverified
  [5, "dup@x.test", "Dina Akter"],          // pending, duplicate TrxID + short payment
  [6, "rejected@x.test", "Rumana Akter"],   // rejected
  [7, "member@x.test", "Mahin Hasan"],      // active member
  [8, "alum@x.test", "Arif Chowdhury"],     // alumni
  [9, "pres@x.test", "Nusrat Jahan"],       // President
  [10, "pr@x.test", "Tasnim Ferdous"],      // Public Relations Secretary
  [11, "treas@x.test", "Sadia Rahman"],     // Treasurer (members.view/export)
  [12, "susp@x.test", "Shakil Ahmed"],      // suspended
];
for (const [n, email, name] of people)
  await sql(`insert into auth.users (id, email, raw_user_meta_data) values ($1,$2,$3) on conflict do nothing`, [id(n), email, { full_name: name }]);
await sql(`update profiles set is_super_admin = true where id = $1`, [id(1)]);
const term = (n, pos, label = "2026-27", start = "2026-07-01", end = null) => sql(
  `insert into committee_terms (member_id, position_id, term_label, start_date, end_date) select $1, id, $3, $4, $5 from positions where name = $2`,
  [id(n), pos, label, start, end]);
await term(9, "President"); await term(2, "General Secretary"); await term(10, "Public Relations Secretary"); await term(11, "Treasurer");
// a past committee
await term(8, "President", "2025-26", "2025-07-01", "2026-06-30");
await term(7, "Research Secretary", "2025-26", "2025-07-01", "2026-06-30");
const ym = (k) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + k); return d.toISOString().slice(0, 10); };
const member = (n, o) => sql(
  `insert into members (id, student_id, department, batch, expected_graduation, university_email, bkash_number, bkash_trxid, fee_amount, interests, status, member_code, rejection_reason, suspension_reason, approved_at, payment_verified_at, phone, created_at)
   values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17, coalesce($18::timestamptz, now()))`,
  [id(n), o.sid, o.dept ?? "CSE", o.batch ?? "61", o.grad ?? ym(24), o.email ?? `s${n}@diu.edu.bd`, o.bkash ?? "01712345678", o.trx, o.fee ?? 205,
   o.interests ?? ["machine-learning"], o.status ?? "pending", o.code ?? null, o.reason ?? null, o.susp ?? null, o.approved ?? null, o.verified ?? null, o.phone ?? null, o.created ?? null]);
await member(4, { sid: "221-15-0004", trx: "9F7A2B3C4D", created: "2026-12-10T08:30:00Z" });
await member(5, { sid: "221-15-0005", trx: "AB12CD34EF", fee: 150, dept: "SWE", batch: "62", created: "2026-12-10T11:00:00Z" });
await member(6, { sid: "221-15-0006", trx: "ZZZ9998887", status: "rejected", reason: "TrxID not found in our bKash statement." });
await member(7, { sid: "221-15-0007", trx: "AB12CD34EF", status: "active", code: "DSC-2026-0001", approved: "2026-11-01T10:00:00Z", verified: "2026-11-01T09:00:00Z", phone: "01811111111" });
await member(8, { sid: "191-15-0008", trx: "OLD0000008", status: "alumni", code: "DSC-2026-0002", grad: ym(-3), dept: "EEE", batch: "52", approved: "2026-11-02T10:00:00Z", verified: "2026-11-02T09:00:00Z" });
await member(12, { sid: "221-15-0012", trx: "SUS0000012", status: "suspended", code: "DSC-2026-0003", susp: "Code of conduct", approved: "2026-11-03T10:00:00Z", verified: "2026-11-03T09:00:00Z" });
for (const n of [2, 9, 10, 11]) await member(n, { sid: `221-15-00${String(n).padStart(2, "0")}9`, trx: `EC000000${String(n).padStart(2, "0")}`, status: "active", code: `DSC-2026-00${10 + n}`, approved: "2026-10-01T10:00:00Z", verified: "2026-10-01T09:00:00Z" });
await sql(`insert into member_code_counters (year, last_value) values (2026, 30) on conflict (year) do update set last_value = 30`);
console.log("seeded", (await sql(`select count(*)::int n from members`))[0].n, "members");
