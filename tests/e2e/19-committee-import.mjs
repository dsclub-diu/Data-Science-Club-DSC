// scripts/import-committee against the stand-in: dry run writes nothing, --apply
// imports, a second --apply changes nothing; then the first Google sign-in on an
// imported email opens the same account's dashboard.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BASE, MOCK, ROOT, done, go, id, ok, page, purgePublic, sql, text } from "./lib.mjs";

const tmp = mkdtempSync(join(tmpdir(), "dsc-import-"));
const run = (...args) => {
  const r = spawnSync(process.execPath, [join(ROOT, "scripts/import-committee/index.mjs"), ...args], {
    encoding: "utf8",
    env: { ...process.env, IMPORT_NO_ENV_FILE: "1", NEXT_PUBLIC_SUPABASE_URL: MOCK, SUPABASE_SECRET_KEY: "test-secret", IMPORT_SITE_URL: BASE,
      IMPORT_PEOPLE_FILE: join(tmp, "people.json"), IMPORT_BACKUP_DIR: join(tmp, "backups") },
  });
  return { code: r.status, out: r.stdout + r.stderr };
};
const show = (r) => console.log(r.out);

// The live situation in small: conveners and some officers are name-only.
const photo = readFileSync(join(ROOT, "public/DSC.png"));
const up = await fetch(`${MOCK}/storage/v1/object/avatars/committee/vp.png`, { method: "POST", headers: { authorization: "Bearer test-secret", "content-type": "image/png" }, body: photo });
ok("site photo uploaded", up.ok);
const photoUrl = `${MOCK}/storage/v1/object/public/avatars/committee/vp.png`;
await sql(`insert into positions (name, tier, sort_order) values ('Convener',1,1), ('Co-Convener',1,2)`);
const person = (name, pos, url = null) => sql(
  `with p as (insert into committee_people (full_name, photo_url) values ($1,$2) returning id)
   insert into committee_terms (committee_person_id, position_id, term_label, start_date) select p.id, x.id, '2026-27', '2026-07-01' from p, positions x where x.name=$3 returning id`, [name, url, pos]);
await person("Conv Ener", "Convener"); await person("Co Conv", "Co-Convener"); await person("Site Vee Pee", "Vice President", photoUrl);
const who = (o) => ({ department: "SWE", position: null, ...o });
writeFileSync(join(tmp, "people.json"), JSON.stringify([
  who({ name: "Sheet Vee Pee", student_id: "221-35-801", batch: "37", email: "Vp35-801@diu.test", position: "Vice President (Research)", type: "UPGRADE", site_name: "Site Vee Pee" }),
  who({ name: "Rakib Hasan", student_id: "221-15-0029", batch: "39", email: "gs@x.test", position: "Vice President (Industry & Career Development Wing)", type: "EXISTING" }),
  who({ name: "Newt Person", student_id: "0242220005341035", batch: "39", email: "newt22205341035@diu.test", position: "General Secretary", type: "NEW" }),
  who({ name: "Ivy Regular", student_id: "242-51-004", batch: "242", department: "ITM", email: "ivy242-51-004@diu.test", type: "NEW" }),
]));
const counts = async () => JSON.stringify((await sql(`select (select count(*) from auth.users)::int u, (select count(*) from members)::int m, (select count(*) from positions)::int p, (select count(*) from committee_terms)::int t, (select count(*) from committee_people)::int c, (select count(*) from audit_log)::int a, (select count(*) from email_queue)::int e`))[0]);

const c0 = await counts();
const dry = run(); show(dry);
ok("dry run is the default and writes nothing", dry.code === 0 && /Dry run/.test(dry.out) && (await counts()) === c0);
const first = run("--apply"); show(first);
ok("apply succeeds and verifies", first.code === 0 && /All checks passed/.test(first.out));
const c1 = await counts();
const again = run("--apply"); show(again);
ok("second apply changes nothing", again.code === 0 && /0 changed, 4 unchanged/.test(again.out) && (await counts()) === c1);
ok("no email queued", (await sql(`select count(*)::int n from email_queue`))[0].n === 0);

const wing = await sql(`select w.tier = v.tier same_tier, w.equal_to_position_id = v.id same_row,
  (select count(*) from position_permissions where position_id = w.id)::int n, (select count(*) from position_permissions where position_id = v.id)::int v
  from positions w, positions v where w.name like 'Vice President (%' and v.name = 'Vice President'`);
ok("three wing Vice Presidents on the VP row with VP permissions", wing.length === 3 && wing.every((w) => w.same_tier && w.same_row && w.n === w.v && w.n > 0));
const m = Object.fromEntries((await sql(`select lower(p.email) email, m.id, m.status, m.member_code, m.card_path, m.expected_graduation from members m join profiles p on p.id = m.id`)).map((r) => [r.email, r]));
const newt = m["newt22205341035@diu.test"];
ok("statuses", newt.status === "alumni" && m["vp35-801@diu.test"].status === "alumni" && m["ivy242-51-004@diu.test"].status === "active" && m["gs@x.test"].status === "alumni");
ok("cards stored", Object.keys(m).filter((e) => e.endsWith("@diu.test")).every((e) => m[e].card_path) && m["gs@x.test"].id === id(2));

/** The whole flow: Sign in button -> Google (stand-in) -> /auth/callback -> landing page. */
async function signIn(from, google) {
  await fetch(`${MOCK}/__google`, { method: "POST", body: JSON.stringify(google) });
  const p = await page(null);
  await go(p, from);
  const callback = p.waitForResponse((r) => r.url().includes("/auth/callback") && r.status() >= 300, { timeout: 30000 });
  await p.evaluate(() => [...document.querySelectorAll("form button")].find((b) => b.textContent.trim() === "Sign in").click());
  // A production build redirects to https://<host>, which the local http server can't serve: open the same path over http.
  const target = new URL((await callback).headers().location, BASE);
  await new Promise((r) => setTimeout(r, 500));
  await go(p, target.pathname + target.search);
  return p;
}
const p = await signIn("/join", { email: "newt22205341035@diu.test", name: "NEWT 35-1035", photo: "https://lh3.googleusercontent.com/a/newt" });
ok(`first Google sign-in from /join opens the dashboard (${p.url()})`, new URL(p.url()).pathname === "/dashboard");
const home = await text(p);
ok("their own membership, no form, no approval steps", home.includes(newt.member_code) && /Alumni/.test(home) && !/In progress|TrxID|graduating/.test(home));
const after = await sql(`select p.id, p.full_name, p.avatar_url from profiles p where lower(p.email) = 'newt22205341035@diu.test'`);
ok("same user id, no second account", after.length === 1 && after[0].id === newt.id);
ok("Google photo saved, name kept", after[0].avatar_url === "https://lh3.googleusercontent.com/a/newt" && after[0].full_name === "Newt Person");
const fp = async () => (await sql(`select card_fingerprint f from members where id = $1`, [newt.id]))[0].f;
const fp0 = await fp();
await go(p, "/dashboard/id-card");
ok("ID card redrawn with the photo", (await fp()) !== fp0 && await p.$eval("main img", (i) => i.complete && i.naturalWidth === 1012));
ok("General Secretary tools available", (await go(p, "/dashboard/approvals")) === 200 && new URL(p.url()).pathname === "/dashboard/approvals");

const v = await signIn("/", { email: "vp35-801@diu.test", name: "Someone Else", photo: "https://lh3.googleusercontent.com/a/vp" });
ok("sign-in from the home page opens the dashboard too", new URL(v.url()).pathname === "/dashboard");
const vp = (await sql(`select full_name, avatar_url from profiles where lower(email) = 'vp35-801@diu.test'`))[0];
ok("upgraded person keeps the site name and photo", vp.full_name === "Site Vee Pee" && vp.avatar_url === photoUrl);

// Pages that show members without a graduation date or payment.
await purgePublic();
const a = await page(1);
await go(a, "/admin/members?q=Newt");
const row = await text(a);
ok("admin list: position badge, no date", row.includes("EC · General Secretary") && row.includes("—"));
await go(a, `/admin/members/${newt.id}`);
ok("admin profile: fee waived", (await text(a)).includes("Waived"));
const code = (await sql(`select verify_code from members where id = $1`, [newt.id]))[0].verify_code;
await go(a, `/verify/${code}`);
const card = await text(a);
ok("verify page valid without 'Valid until'", card.includes("Newt Person") && !card.includes("Valid until"));
await go(a, "/committee");
const tree = await text(a);
ok("tree: conveners there, each person once", ["Conv Ener", "Co Conv", "Site Vee Pee", "Newt Person"].every((n) => tree.split(n).length === 2));
await done();
