import { page, go, shot, text, ok, done, sql, id, sleep, fixture } from "./lib.mjs";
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
// Client-side switch to the static term page (its loading skeleton may show first): wait for the content.
await p.click('nav[aria-label="Committee terms"] a[href*="2025-26"]');
await p.waitForFunction(() => location.search.includes("term=2025-26") && document.querySelector("main h1")?.textContent.includes("2025-26"), { timeout: 30000 }).catch(() => {});
const t = await text(p);
ok("past term shows its people", t.includes("The 2025-26 committee") && t.includes("Arif Chowdhury") && t.includes("Mahin Hasan") && !t.includes("Nusrat Jahan"));
ok("bogus term falls back to current", (await go(p, "/committee?term=1999"), (await text(p)).includes("Meet the committee")));
p = await page(null, { width: 375, height: 800, scheme: "light" }); await go(p, "/committee");
ok("committee no overflow at 375", !(await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
await shot(p, "s6-committee-375-light");
await sql(`delete from committee_terms where term_label='2026-27'`);
p = await page(null); await go(p, "/committee");
ok("empty current committee message", (await text(p)).includes("hasn't been announced yet") && (await text(p)).includes("2025-26"));

// ---------- people without an account (migration 020), as the General Secretary (committee.manage, not super admin)
const toast = async (pp, re, ms = 20000) => { try { await pp.waitForFunction((s) => [...document.querySelectorAll("[data-sonner-toast]")].some((t) => new RegExp(s).test(t.innerText)), { timeout: ms }, re.source); return true; } catch { console.log("   toasts:", await pp.evaluate(() => [...document.querySelectorAll("[data-sonner-toast]")].map((t) => t.innerText).join(" | "))); return false; } };
const clickText = (pp, label, scope = "body") => pp.evaluate((sc, l) => { const b = [...document.querySelector(sc).querySelectorAll("button")].find((x) => x.textContent.trim().startsWith(l) || x.getAttribute("aria-label") === l); if (!b) return false; b.click(); return true; }, scope, label);
await sql(`insert into committee_terms (member_id, position_id, term_label, start_date) select $1, id, '2026-27', '2026-07-01' from positions where name='General Secretary'`, [id(2)]);
p = await page(2); await go(p, "/admin/committee");
ok("people panel empty state", (await text(p)).includes("People without an account") && (await text(p)).includes("None yet"));
await p.type("input[role=combobox]", "Jamal Uddin");
await p.waitForFunction(() => [...document.querySelectorAll("[role=listbox] button")].some((b) => b.textContent.includes("without an account")), { timeout: 15000 });
ok("no match -> offers 'Add ‘Jamal Uddin’ without an account'", await p.evaluate(() => [...document.querySelectorAll("[role=listbox] button")].some((b) => b.textContent.includes("Add ‘Jamal Uddin’ without an account"))));
await clickText(p, "Add ‘Jamal Uddin’", "[role=listbox]");
await p.waitForSelector("[role=dialog] input[type=file]", { timeout: 10000 });
ok("dialog prefilled with the typed name", await p.$eval('[role=dialog] input[id$="-name"]', (i) => i.value === "Jamal Uddin"));
await (await p.$("[role=dialog] input[type=file]")).uploadFile(fixture("photo-1200x900.png"));
await p.waitForFunction(() => !!document.querySelector("[role=dialog] img") || document.querySelector("[role=dialog]").innerText.includes("Change photo"), { timeout: 30000 });
await p.type('[role=dialog] input[id$="-dept"]', "CSE");
await p.type('[role=dialog] input[id$="-batch"]', "50");
await p.type('[role=dialog] input[id$="-email"]', "jamal@old.test");
const hr = await p.$eval("[role=dialog] select", (s) => [...s.options].find((o) => o.text.startsWith("HR Secretary")).value);
ok("tier 1-2 disabled in the dialog too", await p.$eval("[role=dialog] select", (s) => [...s.options].find((o) => o.text.startsWith("Vice President")).disabled));
await (await p.$("[role=dialog] select")).select(hr);
await shot(p, "s6-committee-add-person", false);
await clickText(p, "Add and assign", "[role=dialog]");
ok("added + assigned", await toast(p, /Added Jamal Uddin \(no account\) and assigned the term/));
const jp = (await sql(`select * from committee_people where full_name='Jamal Uddin'`))[0];
ok("person stored (photo in avatars/committee/, email, created_by)", jp && /\/avatars\/committee\/.+\.jpg$/.test(jp.photo_url ?? "") && jp.email === "jamal@old.test" && jp.batch === "50" && jp.created_by === id(2));
ok("term stored with committee_person_id only", (await sql(`select count(*)::int n from committee_terms t join positions p on p.id=t.position_id where committee_person_id=$1 and member_id is null and p.name='HR Secretary' and term_label='2026-27'`, [jp?.id]))[0].n === 1);
ok("audit: person + term inserts by the GS", (await sql(`select count(*)::int n from audit_log where actor_id=$1 and action in ('committee_people.insert','committee_terms.insert') and created_at > now() - interval '5 minutes'`, [id(2)]))[0].n >= 2);
await go(p, "/admin/committee");
ok("term listed with 'No account'", await p.evaluate(() => [...document.querySelectorAll("li")].some((l) => l.innerText.includes("Jamal Uddin") && l.innerText.includes("No account") && l.innerText.includes("HR Secretary"))));
ok("delete disabled while they hold a term", await p.$eval('button[aria-label="Delete Jamal Uddin"]', (b) => b.disabled));
// search now finds the name-only person, labelled, without the add option
await p.type("input[role=combobox]", "Jamal");
await p.waitForSelector("[role=listbox] button", { timeout: 15000 }); await sleep(400);
const opts = await p.$$eval("[role=listbox] button", (bs) => bs.map((b) => b.innerText.replace(/\s+/g, " ")));
ok(`search shows the name-only person (${opts})`, opts.some((o) => o.includes("Jamal Uddin") && o.includes("No account")) && !opts.some((o) => o.includes("without an account")));
// public: photo + name + position, never the email
let pub = await page(null); await go(pub, "/committee");
ok("public tree shows the name-only person", (await text(pub)).includes("Jamal Uddin") && (await text(pub)).includes("HR Secretary") && !(await text(pub)).includes("jamal@old.test"));
await pub.click('button[aria-label^="Jamal Uddin"]'); await sleep(800);
const jsheet = await text(pub, "[role=dialog]");
ok(`sheet: department + batch, no email (${jsheet.slice(0, 80)})`, jsheet.includes("CSE") && jsheet.includes("50") && !jsheet.includes("jamal@old.test"));
ok("photo served from avatars bucket", await pub.$eval("[role=dialog]", (d) => [...d.querySelectorAll("img")].some((i) => i.src.includes("/avatars/committee/"))));
// edit
await go(p, "/admin/committee");
await p.click('button[aria-label="Edit Jamal Uddin"]');
await p.waitForSelector('[role=dialog] input[id$="-li"]', { timeout: 10000 });
await p.$eval('[role=dialog] input[id$="-batch"]', (i) => (i.value = "")); await p.type('[role=dialog] input[id$="-batch"]', "51");
await p.type('[role=dialog] input[id$="-li"]', "https://linkedin.com/in/jamal");
await clickText(p, "Save", "[role=dialog]");
ok("edited", await toast(p, /^Saved/));
ok("edit stored + audited", (await sql(`select batch, linkedin_url from committee_people where id=$1`, [jp?.id]))[0]?.batch === "51"
  && (await sql(`select count(*)::int n from audit_log where action='committee_people.update' and target_id=$1 and actor_id=$2`, [jp?.id, id(2)]))[0].n === 1);
await go(p, "/admin/committee");
await p.click('button[aria-label="Edit Jamal Uddin"]'); await p.waitForSelector('[role=dialog] input[id$="-li"]', { timeout: 10000 });
await p.$eval('[role=dialog] input[id$="-li"]', (i) => (i.value = "")); await p.type('[role=dialog] input[id$="-li"]', "javascript:alert(1)");
await clickText(p, "Save", "[role=dialog]");
ok("bad link refused", await toast(p, /LinkedIn link must start with http/));
await p.keyboard.press("Escape"); await sleep(300);
// past committees show name-only people too
await sql(`insert into committee_people (id, full_name, department, batch) values ($1, 'Kamrul Islam', 'EEE', '40')`, [id(300)]);
await sql(`insert into committee_terms (committee_person_id, position_id, term_label, start_date, end_date) select $1, id, '2019-20', '2019-07-01', '2020-06-30' from positions where name='President'`, [id(300)]);
await go(pub, "/committee?term=2019-20");
ok("past committee shows a name-only President (initials, no photo)", (await text(pub)).includes("Kamrul Islam") && (await text(pub)).includes("President")
  && await pub.evaluate(() => [...document.querySelectorAll("button")].some((b) => (b.getAttribute("aria-label") ?? "").startsWith("Kamrul Islam") && b.innerText.includes("KI"))));
// link: GS can't link a tier-1 term; super admin can
await go(p, "/admin/committee");
const linkTo = async (pp, who, search) => {
  await pp.click(`button[aria-label="Link ${who} to an account"]`);
  await pp.waitForSelector("[role=dialog] input[role=combobox]", { timeout: 10000 });
  await pp.$eval("[role=dialog] input[role=combobox]", (i) => (i.value = "")); await pp.type("[role=dialog] input[role=combobox]", search);
  await pp.waitForSelector("[role=dialog] [role=listbox] button", { timeout: 15000 });
  await pp.click("[role=dialog] [role=listbox] button");
  await clickText(pp, "Link and move terms", "[role=dialog]");
};
await linkTo(p, "Kamrul Islam", "Arif");
ok("GS can't link a President term", await toast(p, /Only a super admin can link this/));
ok("...nothing moved", (await sql(`select count(*)::int n from committee_terms where committee_person_id=$1`, [id(300)]))[0].n === 1);
await p.keyboard.press("Escape"); await sleep(300);
await go(p, "/admin/committee");
await linkTo(p, "Jamal Uddin", "Nadia");
ok("linked Jamal to Nadia", await toast(p, /Linked\. 1 term moved to the account/));
ok("term moved, person removed", (await sql(`select count(*)::int n from committee_terms t join positions p on p.id=t.position_id where member_id=$1 and p.name='HR Secretary'`, [id(3)]))[0].n === 1
  && (await sql(`select count(*)::int n from committee_people where id=$1`, [jp?.id]))[0].n === 0);
const la = (await sql(`select actor_id, new_data from audit_log where action='committee_people.link' and target_id=$1`, [jp?.id]))[0];
ok("link audit-logged", la && la.actor_id === id(2) && la.new_data.profile_id === id(3) && la.new_data.person.full_name === "Jamal Uddin");
await go(pub, "/committee");
ok("public tree now shows the account's name", (await text(pub)).includes("Nadia Karim") && !(await text(pub)).includes("Jamal Uddin"));
const sa = await page(1); await go(sa, "/admin/committee");
await linkTo(sa, "Kamrul Islam", "Arif");
ok("super admin links the President term", await toast(sa, /Linked\. 1 term moved/));
// delete a person without terms
await sql(`insert into committee_people (id, full_name) values ($1, 'Typo Person')`, [id(301)]);
await go(p, "/admin/committee");
await p.click('button[aria-label="Delete Typo Person"]'); await sleep(200);
await clickText(p, "Confirm delete");
ok("deleted person without terms", await toast(p, /Person removed/));
ok("delete audited", (await sql(`select count(*)::int n from audit_log where action='committee_people.delete' and target_id=$1 and actor_id=$2`, [id(301), id(2)]))[0].n === 1);
await shot(p, "s6-committee-people", true);
// not for people without committee.manage
const tr = await page(11); await go(tr, "/admin/committee");
ok("Treasurer can't open /admin/committee", !tr.url().includes("/admin/committee"));
await done();
