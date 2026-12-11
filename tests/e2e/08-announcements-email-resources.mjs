import { page, go, shot, text, ok, done, sql, id, sleep, typeIn } from "./lib.mjs";
const toast = async (p, re, ms = 20000) => { try { await p.waitForFunction((s) => [...document.querySelectorAll("[data-sonner-toast]")].some((t) => new RegExp(s).test(t.innerText)), { timeout: ms }, re.source); return true; } catch { console.log("   toasts:", await p.evaluate(() => [...document.querySelectorAll("[data-sonner-toast]")].map((t) => t.innerText).join(" | "))); return false; } };
const btnIn = (p, scopeSel, label) => p.evaluateHandle((s, l) => { const scopes = s ? [...document.querySelectorAll(s)] : [document.body]; for (const sc of scopes) { const b = [...sc.querySelectorAll("button")].find((x) => x.textContent.trim().startsWith(l)); if (b) return b; } return null; }, scopeSel, label);
const click = async (p, label, scope = null) => { const h = (await btnIn(p, scope, label)).asElement(); if (!h) throw new Error("no button " + label); await h.click(); };
const article = (p, title) => p.evaluateHandle((t) => [...document.querySelectorAll("article")].find((a) => a.querySelector("h3,h2")?.textContent.includes(t)), title);
const clickIn = async (p, title, label) => { const a = (await article(p, title)).asElement(); const b = await a.evaluateHandle((el, l) => [...el.querySelectorAll("button")].find((x) => x.textContent.trim().startsWith(l) || x.getAttribute("aria-label")?.startsWith(l)), label); await b.asElement().click(); };
const preview = async (p) => { await p.waitForFunction(() => /recipient|Pick/.test(document.querySelector("[data-testid=recipient-preview]")?.innerText ?? ""), { timeout: 20000 }); return text(p, "[data-testid=recipient-preview]"); };

// ---------- Treasurer posts (announcements.post, no messages perms)
let p = await page(11); await go(p, "/dashboard/announce");
ok("treasurer: no email toggle", !(await p.$('button[aria-label="Also email it"]')));
await p.type("#ann-title", "Python workshop on Friday");
await p.type("textarea", "Bring a **laptop**.\n\n- Room 701\n- 3 pm\n\n<script>alert(1)</script>");
ok("live preview renders markdown", (await p.$eval("[data-testid=md-preview]", (e) => e.innerHTML)).includes("<strong>laptop</strong>"));
ok("preview escapes html", !(await p.$("[data-testid=md-preview] script")));
await shot(p, "s8-announce-compose-dark", false);
await click(p, "Publish", "#composer"); ok("published", await toast(p, /Published/));
await go(p, "/dashboard/announce");
await p.type("#ann-title", "Members meetup");
await p.type("textarea", "Only for members: pizza night.");
await p.select("#ann-aud", "members");
await click(p, "Publish", "#composer"); ok("members-only published", await toast(p, /Published/));
await go(p, "/dashboard/announce");
ok("treasurer: no hide button", !(await p.evaluate(() => [...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Hide"))));

// ---------- visibility
let a = await page(null); await go(a, "/announcements");
let t = await text(a);
ok("anon sees public, not members-only", t.includes("Python workshop on Friday") && !t.includes("Members meetup"));
ok("public page renders markdown, no script", (await a.$eval("main", (m) => m.innerHTML)).includes("<strong>laptop</strong>") && !(await a.$("main article script")));
ok("author shown", t.includes("by Sadia Rahman"));
await shot(a, "s8-announcements-light-anon");
// The public page is the same for everyone; members-only posts live in the dashboard.
let m = await page(7); await go(m, "/announcements"); t = await text(m);
ok("member: public page shows public posts only", t.includes("Python workshop on Friday") && !t.includes("Members meetup"));
await go(m, "/dashboard/announcements"); t = await text(m);
ok("active member sees members-only in dashboard", t.includes("Members meetup") && t.includes("Members only"));
let n = await page(3); await go(n, "/dashboard/announcements");
ok(`non-member can't open dashboard announcements (${n.url()})`, new URL(n.url()).pathname === "/");

// ---------- GS moderates + emails
p = await page(2); await go(p, "/dashboard/announce");
await clickIn(p, "Python workshop", "Hide"); ok("hidden", await toast(p, /Hidden from the site/));
await go(a, "/announcements"); ok("anon no longer sees hidden", !(await text(a)).includes("Python workshop"));
await go(p, "/dashboard/announce");
await clickIn(p, "Python workshop", "Unhide"); ok("unhidden", await toast(p, /Visible again/));
await go(p, "/dashboard/announce");
await clickIn(p, "Python workshop", "Email");
const pv = await preview(p);
ok(`email preview count (${pv})`, /\d+ recipients?/.test(pv) && /sends left today/.test(pv));
const before = (await sql(`select count(*)::int n from email_queue where kind='announcement'`))[0].n;
await click(p, "Queue email"); ok("announcement emailed", await toast(p, /Emailing \d+/));
const queued = (await sql(`select count(*)::int n from email_queue where kind='announcement'`))[0].n - before;
const expected = (await sql(`select count(*)::int n from email_recipients()`))[0].n;
ok(`queued ${queued} = recipients ${expected}`, queued === expected && queued > 0);
ok("emailed_at set + audit", (await sql(`select emailed_at from announcements where title like 'Python%'`))[0].emailed_at && (await sql(`select count(*)::int n from audit_log where action='messages.send_all'`))[0].n >= 1);
await go(p, "/dashboard/announce");
ok("email button gone after sending", !(await p.evaluate(() => { const a = [...document.querySelectorAll("article")].find((x) => x.innerText.includes("Python workshop")); return [...a.querySelectorAll("button")].some((b) => b.textContent.trim() === "Email"); })));
// GS edits Treasurer's post (moderator)
await clickIn(p, "Members meetup", "Edit"); await sleep(300);
await typeIn(p, "#ann-title", "Members meetup (moved)");
await click(p, "Save", "#composer"); ok("moderator edit", await toast(p, /Saved/));
// delete (two-click)
await go(p, "/dashboard/announce");
await clickIn(p, "Members meetup", "Delete"); await sleep(200);
await click(p, "Confirm delete"); ok("deleted", await toast(p, /Deleted/));

// ---------- /ec/email: PR (segment only)
p = await page(10); await go(p, "/dashboard/email");
ok("PR: no 'all members' option", !(await text(p)).includes("All active members"));
let pt = await preview(p); ok("segment needs dept/batch", /Pick a department/.test(pt));
await p.select("select[id$='-dept']", "CSE"); await sleep(200);
pt = await preview(p); ok(`CSE segment count (${pt})`, /\d+ recipient/.test(pt));
const cse = Number(pt.match(/(\d+) recipient/)[1]);
await p.type("#mail-subject", "CSE study circle");
await p.type("textarea", "We start **Monday**. Reply to this email to join.");
await click(p, "Queue email"); await sleep(200);
ok("armed confirm", (await text(p, "form")).includes("Confirm: queue it now"));
const b2 = (await sql(`select count(*)::int n from email_queue where kind='bulk'`))[0].n;
await click(p, "Confirm: queue it now"); ok("bulk queued", await toast(p, new RegExp(`Queued for ${cse}`)));
ok("bulk rows", (await sql(`select count(*)::int n from email_queue where kind='bulk'`))[0].n - b2 === cse);
ok("segment audit", (await sql(`select new_data->>'audience' a from audit_log where action='messages.send_segment' order by id desc limit 1`))[0]?.a?.includes("CSE"));
await shot(p, "s8-email-dark", false);
// GS: all + opt-out
p = await page(2); await go(p, "/dashboard/email");
const allCount = Number((await preview(p)).match(/(\d+) recipient/)[1]);
await sql(`update profiles set email_opt_out=true where id=$1`, [id(7)]);
await go(p, "/dashboard/email");
ok("opt-out reduces count", Number((await preview(p)).match(/(\d+) recipient/)[1]) === allCount - 1);
await sql(`update profiles set email_opt_out=false where id=$1`, [id(7)]);
m = await page(7); await go(m, "/dashboard/email"); ok("member bounced from /dashboard/email", m.url().includes("denied=1"));

// ---------- resources
p = await page(11); await go(p, "/dashboard/resources");
await click(p, "Share a resource");
await p.type("#r-title", "StatQuest: linear regression"); await p.type("#r-url", "https://www.youtube.com/watch?v=nk2CQITm_eo");
await p.select("#r-type", "video"); await p.type("#r-tags", "Statistics, regression"); await p.type("#r-desc", "Clear visual explanation.");
await click(p, "Share", "form"); ok("shared -> pending message", await toast(p, /once a moderator approves/));
await go(p, "/dashboard/resources");
await click(p, "Share a resource");
await p.type("#r-title", "Bad link to withdraw"); await p.type("#r-url", "https://example.com/x");
await click(p, "Share", "form"); ok("second share", await toast(p, /approves/));
await go(p, "/dashboard/resources");
ok("own pending listed", (await text(p)).includes("Your submissions") && (await text(p)).includes("Waiting for approval"));
await clickIn(p, "Bad link to withdraw", "Withdraw"); await sleep(200); await clickIn(p, "Bad link to withdraw", "Confirm withdraw");
ok("withdrawn", await toast(p, /Removed/));
m = await page(7); await go(m, "/dashboard/resources");
ok("member doesn't see pending", !(await text(m)).includes("StatQuest"));
p = await page(2); await go(p, "/dashboard/moderation");
ok("review queue shows it", (await text(p)).includes("StatQuest") && (await text(p)).includes("1 waiting"));
await clickIn(p, "StatQuest", "Approve"); ok("approved", await toast(p, /Approved/));
await go(p, "/dashboard/resources"); await click(p, "Share a resource");
await p.type("#r-title", "pandas docs"); await p.type("#r-url", "https://pandas.pydata.org/docs/"); await p.select("#r-type", "article"); await p.type("#r-tags", "python");
await click(p, "Share", "form"); ok("moderator share auto-approved", await toast(p, /Shared\./));
await go(m, "/dashboard/resources"); t = await text(m);
ok("member sees approved", t.includes("StatQuest") && t.includes("pandas docs") && t.includes("Shared by Sadia Rahman"));
await shot(m, "s8-resources-dark");
await go(m, "/dashboard/resources?q=regression"); t = await text(m); ok("search", t.includes("StatQuest") && !t.includes("pandas docs"));
await go(m, "/dashboard/resources?type=article"); t = await text(m); ok("type filter", !t.includes("StatQuest") && t.includes("pandas docs"));
await go(m, "/dashboard/resources?tag=statistics"); t = await text(m); ok("tag filter", t.includes("StatQuest") && !t.includes("pandas docs") && t.includes("#statistics"));
await go(m, "/dashboard/resources?q=nothingmatches"); ok("empty search state", (await text(m)).includes("No matches"));
await go(m, "/dashboard/resources?q=a%2Cb%29%28"); ok("weird search doesn't crash", (await text(m)).includes("Resources"));
n = await page(3); await go(n, "/dashboard/resources"); ok(`non-member has no resources page (${n.url()})`, new URL(n.url()).pathname === "/");
let al = await page(8); await go(al, "/dashboard/resources"); ok("alumni sees library", (await text(al)).includes("StatQuest"));
m = await page(7); await go(m, "/dashboard/moderation"); ok("member bounced from review", m.url().includes("denied=1"));

for (const [who, path] of [[2, "/dashboard/announce"], [10, "/dashboard/email"], [7, "/dashboard/resources"], [null, "/announcements"], [2, "/dashboard/moderation"]]) {
  const q = await page(who, { width: 375, height: 800 }); await go(q, path);
  ok(`${path} no overflow at 375`, !(await q.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
  if (path === "/dashboard/announce") await shot(q, "s8-announce-375");
}
await done();
