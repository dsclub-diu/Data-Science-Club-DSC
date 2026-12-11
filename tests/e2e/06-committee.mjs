import { page, go, shot, text, ok, done, sql, id, sleep } from "./lib.mjs";
const extra = [["Tanvir Ahmed", "Vice President"], ["Imran Hossain", "Joint Secretary"], ["Mehjabin Akter", "International Relations Secretary"], ["Arif Rahman", "Student Welfare Secretary"],
  ["Tasnia Haque", "Women Student Welfare Secretary"], ["Shakil Khan", "AI & Automation Secretary"], ["Mahmud Hasan", "Development Secretary"], ["Riya Das", "Creative Designer Secretary"],
  ["Ashik Rahman", "Research Secretary"], ["Nabila Sultana", "HR Secretary"], ["Fahim Ahmed", "Sports Secretary"], ["Sumaiya Akter", "Media & Press Secretary"]];
for (const [i, [name, pos]] of extra.entries()) {
  const uid = id(100 + i);
  await sql(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`, [uid, `x${i}@x.test`, JSON.stringify({ full_name: name })]);
  await sql(`insert into committee_terms (member_id, position_id, term_label, start_date) select $1, id, '2026-27', '2026-07-01' from positions where name=$2`, [uid, pos]);
}
await sql(`update profiles set department='CSE', batch='60', show_email=true, phone='01799999999', show_phone=false where id=$1`, [id(9)]);
let p = await page(null);
await go(p, "/committee");
const rows = await p.$$eval('ol[aria-label="Committee hierarchy"] > li', (lis) => lis.map((li) => [...li.querySelectorAll(":scope > ul > li")].map((x) => x.innerText.split("\n").at(-1))));
console.log(JSON.stringify(rows));
ok("row 1 = President only", rows[0].length === 1 && rows[0][0] === "President");
ok("row 2 = Vice President", rows[1].every((x) => x === "Vice President"));
const r3 = rows.find((r) => r.includes("Treasurer"));
ok("Treasurer on GS's row, right after GS", r3 && r3.indexOf("Treasurer") === r3.indexOf("General Secretary") + 1);
ok("6 tier rows", rows.length === 6);
await shot(p, "s6-committee-dark");
// sheet
await p.click('button[aria-label^="Nusrat Jahan"]'); await sleep(800);
const sheet = await text(p, "[role=dialog]");
ok(`sheet shows public fields only (${sheet.replace(/\s+/g, " ").slice(0, 120)})`, sheet.includes("President") && sheet.includes("pres@x.test") && sheet.includes("CSE") && !sheet.includes("01799999999"));
await shot(p, "s6-committee-sheet", false);
await p.keyboard.press("Escape"); await sleep(400);
// tabs
const tabs = await p.$$eval('nav[aria-label="Committee terms"] a', (as) => as.map((a) => a.textContent));
ok(`tabs ${tabs}`, tabs[0] === "Current" && tabs.includes("2025-26"));
await Promise.all([p.waitForNavigation({ waitUntil: "networkidle0" }), p.click('nav[aria-label="Committee terms"] a[href*="2025-26"]')]);
const t = await text(p);
ok("past term shows its people", t.includes("The 2025-26 committee") && t.includes("Arif Chowdhury") && t.includes("Mahin Hasan") && !t.includes("Nusrat Jahan"));
ok("bogus term falls back to current", (await go(p, "/committee?term=1999"), (await text(p)).includes("Meet the committee")));
p = await page(null, { width: 375, height: 800, scheme: "light" }); await go(p, "/committee");
ok("committee no overflow at 375", !(await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
await shot(p, "s6-committee-375-light");
await sql(`delete from committee_terms where term_label='2026-27'`);
p = await page(null); await go(p, "/committee");
ok("empty current committee message", (await text(p)).includes("hasn't been announced yet") && (await text(p)).includes("2025-26"));
await done();
