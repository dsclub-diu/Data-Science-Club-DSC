import { ok, done, sql, BASE } from "./lib.mjs";
import { readFileSync, writeFileSync } from "node:fs";
const SECRET = "test-cron-secret-0123456789";
const cron = (h = { authorization: `Bearer ${SECRET}` }) => fetch(`${BASE}/api/cron/send-mail`, { headers: h }).then(async (r) => ({ status: r.status, body: await r.json() }));
writeFileSync("smtp-out.jsonl", "");
ok("no secret -> 401", (await cron({})).status === 401);
ok("wrong secret -> 401", (await cron({ authorization: "Bearer nope-nope-nope-nope" })).status === 401);
// queue: rejection email via the real action path is UI; here enqueue directly via DB like the app does
await sql(`select set_config('request.jwt.claim.sub', '', false)`);
await sql(`insert into email_queue (to_address, subject, html, text, kind, priority) values ('bulk1@x.test','Bulk','<p>b</p>','b','bulk',0), ('tx@x.test','Welcome','<p>w</p>','w','welcome',10)`);
await sql(`insert into email_queue (to_address, subject, html, kind, priority, attachments) values ('att@x.test','Bad attachment','<p>x</p>','welcome',10, '[{"filename":"card.png","contentType":"image/png","bucket":"id-cards","path":"missing/card.png"}]')`);
const r1 = await cron({ "x-cron-secret": SECRET });
console.log(JSON.stringify(r1));
ok("x-cron-secret accepted, sends", r1.status === 200 && r1.body.sent >= 2 && r1.body.failed === 1);
const out = readFileSync("smtp-out.jsonl", "utf8").trim().split("\n").filter(Boolean).map(JSON.parse);
ok(`sink received ${out.length}`, out.length >= 2);
ok("priority order: welcome before bulk", out.findIndex((m) => m.data.includes("Subject: Welcome")) < out.findIndex((m) => m.data.includes("Subject: Bulk")));
const bad = (await sql(`select status, attempts, last_error from email_queue where to_address='att@x.test'`))[0];
ok(`failed attachment -> retry pending ${JSON.stringify(bad)}`, bad.status === "pending" && bad.attempts === 1 && /missing/.test(bad.last_error));
const dig = await sql(`select count(*)::int n from email_queue where kind='digest'`);
const hour = 24; // DIGEST_HOUR_DHAKA=0 in the test env
ok(`digest queued only after 09:00 Dhaka (hour ${hour}, ${dig[0].n} digests)`, hour >= 9 ? dig[0].n >= 2 : dig[0].n === 0);
if (hour >= 9) {
  const r2 = await cron(); ok("digest not queued twice", r2.body.digest === 0);
  const d = readFileSync("smtp-out.jsonl", "utf8");
  ok("digest mail delivered with applicant", d.includes("Pending applications") && d.includes("9F7A2B3C4D"));
}
// daily limit
await sql(`insert into email_queue (to_address, subject, html, kind) select 'l'||g||'@x.test','L','<p>l</p>','bulk' from generate_series(1,5) g`);
await sql(`update email_queue set sent_at = now(), status='sent' where status='sent'`);
const sentNow = (await sql(`select count(*)::int n from email_queue where status='sent'`))[0].n;
await sql(`insert into email_queue (to_address, subject, html, kind, status, sent_at) select 'f'||g||'@x.test','F','<p>f</p>','bulk','sent',now() from generate_series(1, ${450 - sentNow - 2}) g`);
const r3 = await cron();
ok(`daily limit caps the batch at the 2 remaining (${JSON.stringify(r3.body)})`, r3.body.claimed === 2);
const r4 = await cron(); ok("limit reached -> nothing claimed", r4.body.claimed === 0);
await done();
