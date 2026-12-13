import { BASE, page, go as goIdle, shot, text, ok, done, sql, id, sleep, typeIn, ROOT } from "./lib.mjs";
const go = (p, path) => path === "/" ? p.goto(BASE + "/", { waitUntil: "networkidle2", timeout: 90000 }).then(() => new Promise((r) => setTimeout(r, 1500))) : goIdle(p, path);
const IMG = ["hero-logo.png", "in-data-we-trust.png", "hero-end-sample.png"].map((f) => `${ROOT}/public/brand/${f}`);
const toast = async (p, re, ms = 30000) => { try { await p.waitForFunction((s) => [...document.querySelectorAll("[data-sonner-toast]")].some((t) => new RegExp(s).test(t.innerText)), { timeout: ms }, re.source); return true; } catch { console.log("   toasts:", await p.evaluate(() => [...document.querySelectorAll("[data-sonner-toast]")].map((t) => t.innerText).join(" | "))); return false; } };
const click = async (p, label, scope = "body") => { const h = (await p.evaluateHandle((s, l) => [...document.querySelector(s).querySelectorAll("button")].find((x) => x.textContent.trim().startsWith(l) || x.getAttribute("aria-label")?.startsWith(l)) ?? null, scope, label)).asElement(); if (!h) throw new Error("no button " + label); await h.click(); };
const setVal = (p, sel, v) => p.$eval(sel, (el, v) => { const proto = el.tagName === "SELECT" ? HTMLSelectElement.prototype : el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v); el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); }, v);
const btnInItem = async (item, label) => (await item.evaluateHandle((li, l) => [...li.querySelectorAll("button")].find((b) => b.textContent.trim() === l) ?? null, label)).asElement();

// ---------- events
let p = await page(2); await go(p, "/admin/content");
ok("content tabs", /Events.*Gallery.*Home page text.*Moderation/.test(await text(p, 'nav[aria-label="Content sections"]')));
await click(p, "New event"); await sleep(400);
await p.type("#ev-title", "Intro to Kaggle Night");
ok("slug auto", (await p.$eval("#ev-slug", (e) => e.value)) === "intro-to-kaggle-night");
await setVal(p, "#ev-start-date", "2027-01-20"); await setVal(p, "#ev-start-time", "15:00"); await setVal(p, "#ev-end-time", "18:00");
await p.type("#ev-sum", "Team up and try your first competition.");
await p.type("#ev-loc", "DIU Smart City, Room 712");
const ci = await p.$("[data-testid=cover-input]"); await ci.uploadFile(IMG[2]);
await p.waitForFunction(() => document.querySelector("[role=dialog]")?.innerText.includes("Replace"), { timeout: 30000 });
ok("future date defaults to draft", (await text(p, "[data-testid=ev-status-badge]")).toLowerCase() === "draft");
await click(p, "Publish", "[role=dialog]"); ok("event created", await toast(p, /Event published/));
const ev = (await sql(`select starts_at, ends_at, all_day, cover_image_url from events where slug='intro-to-kaggle-night'`))[0];
ok(`Dhaka time stored as UTC (${new Date(ev.starts_at).toISOString()})`, new Date(ev.starts_at).toISOString() === "2027-01-20T09:00:00.000Z" && new Date(ev.ends_at).toISOString() === "2027-01-20T12:00:00.000Z" && ev.all_day === false);
ok("cover in event-covers bucket", /\/storage\/v1\/object\/public\/event-covers\/intro-to-kaggle-night\//.test(ev.cover_image_url));
ok("cover served", (await fetch(ev.cover_image_url)).status === 200);
// slug clash
await go(p, "/admin/content"); await click(p, "New event"); await sleep(300);
await p.type("#ev-title", "Intro to Kaggle Night"); await setVal(p, "#ev-start-date", "2027-02-01");
await click(p, "Publish", "[role=dialog]"); ok("duplicate slug message", await toast(p, /slug is already used/));
await p.keyboard.press("Escape");

// all-day: date only, no time
await go(p, "/admin/content"); await click(p, "New event"); await sleep(300);
await p.type("#ev-title", "Sports Day"); await setVal(p, "#ev-start-date", "2027-03-14"); await p.type("#ev-loc", "Daffodil Smart City");
await click(p, "Publish", "[role=dialog]"); ok("all-day event saved", await toast(p, /Event published/));
const sd = (await sql(`select starts_at, ends_at, all_day from events where slug='sports-day'`))[0];
ok(`all-day stored as the Dhaka day (${new Date(sd.starts_at).toISOString()} .. ${new Date(sd.ends_at).toISOString()})`,
  sd.all_day === true && new Date(sd.starts_at).toISOString() === "2027-03-13T18:00:00.000Z" && new Date(sd.ends_at).toISOString() === "2027-03-14T17:59:59.999Z");
await go(p, "/admin/content");
ok("admin list: all-day shows date only", (await text(p, "main")).includes("Sun, 14 Mar 2027 · Daffodil Smart City"));
// past date defaults to published (Enter submits with the default), with a cover
await click(p, "New event"); await sleep(300);
await p.type("#ev-title", "Data Viz Bootcamp"); await setVal(p, "#ev-start-date", "2026-11-08"); await setVal(p, "#ev-start-time", "10:00");
ok("past date defaults to published", (await text(p, "[data-testid=ev-status-badge]")).toLowerCase() === "published");
await (await p.$("[data-testid=cover-input]")).uploadFile(IMG[0]);
await p.waitForFunction(() => document.querySelector("[role=dialog]")?.innerText.includes("Replace"), { timeout: 30000 });
await p.focus("#ev-title"); await p.keyboard.press("Enter"); ok("past event published by default", await toast(p, /Event published/));
ok("db: past event published", (await sql(`select status from events where slug='data-viz-bootcamp'`))[0]?.status === "published");
// past date, but saved as a draft: stays hidden
await go(p, "/admin/content"); await click(p, "New event"); await sleep(300);
await p.type("#ev-title", "Secret Planning Meetup"); await setVal(p, "#ev-start-date", "2026-11-20");
await click(p, "Save as draft", "[role=dialog]"); ok("past draft saved", await toast(p, /Draft created/));
ok("db: draft", (await sql(`select status from events where slug='secret-planning-meetup'`))[0]?.status === "draft");
await shot(p, "s9-content-events-dark");

// public: past section with cover, drafts hidden, all-day date only (dark + light, desktop + 375px)
const coverIn = (pg, sel, title) => pg.$$eval(`${sel} li`, (lis, t) => { const li = lis.find((l) => l.innerText.includes(t)); const img = li?.querySelector("img"); if (!img) return null; const r = img.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), card: Math.round(li.getBoundingClientRect().width) }; }, title);
for (const [scheme, width] of [["dark", 1440], ["light", 1440], ["light", 375], ["dark", 375]]) {
  const e = await page(null, { scheme, width, height: 900 }); const tag = `${scheme}-${width}`;
  await go(e, "/events");
  const past = await text(e, "section#past");
  ok(`${tag} /events: past event under Past events`, past.includes("Data Viz Bootcamp"));
  ok(`${tag} /events: draft hidden`, !(await text(e, "main")).includes("Secret Planning Meetup"));
  ok(`${tag} /events: all-day shows date only`, (await text(e, "main")).includes("Sun, 14 Mar 2027 · Daffodil Smart City"));
  const c = await coverIn(e, "section#past", "Data Viz Bootcamp");
  ok(`${tag} /events: past card has its cover (${JSON.stringify(c)})`, !!c && (width > 640 ? c.w === 160 && c.h === 100 : c.w > 250 && c.w < c.card));
  await e.waitForFunction(() => [...document.querySelectorAll("section#past img")].every((i) => i.complete && i.naturalWidth > 0), { timeout: 15000 }).catch(() => {});
  ok(`${tag} /events: cover loaded`, await e.$$eval("section#past img", (is) => is.length > 0 && is.every((i) => i.naturalWidth > 0)));
  await shot(e, `s9-events-${tag}`);
  await go(e, "/"); await e.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await sleep(800);
  const hp = await text(e, 'section[aria-labelledby="past-h"]');
  ok(`${tag} home: past event under Past events`, hp.includes("Data Viz Bootcamp") && !hp.includes("Secret Planning Meetup"));
  ok(`${tag} home: "All past events" -> /events#past`, await e.$eval('section[aria-labelledby="past-h"]', (s) => [...s.querySelectorAll("a")].some((a) => a.textContent.includes("All past events") && a.getAttribute("href") === "/events#past")));
  ok(`${tag} home: past card has its cover`, !!(await coverIn(e, 'section[aria-labelledby="past-h"]', "Data Viz Bootcamp")));
  ok(`${tag} home: draft hidden`, !(await text(e, "main")).includes("Secret Planning Meetup"));
  ok(`${tag} home: no horizontal overflow`, await e.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await e.$eval('section[aria-labelledby="past-h"]', (s) => s.scrollIntoView()); await sleep(400);
  await shot(e, `s9-home-past-${tag}`, false);
  await e.browserContext().close();
}
await go(p, "/events/sports-day");
ok("event page: all-day shows date only", /Sun, 14 Mar 2027(?! ·)/.test(await text(p, "main")) && !(await text(p, "main")).includes("(Dhaka time)"));
await go(p, "/events/data-viz-bootcamp");
ok("event page: timed shows time", (await text(p, "main")).includes("Sun, 8 Nov 2026 · 10:00 am"));

// ---------- home blocks
await go(p, "/admin/content?tab=home");
await typeIn(p, "#hb-about", "Who we are");
await setVal(p, "form[aria-label^='About'] textarea", "We are **400+ students** who learn data science together.");
await click(p, "Save", "form[aria-label^='About']"); ok("block saved", await toast(p, /Home page updated/));

// ---------- gallery
await go(p, "/admin/content?tab=gallery");
await click(p, "New album"); await sleep(300);
await p.type("#al-title", "Kaggle Night 2026");
await p.select("#al-event", (await sql(`select id from events where slug='intro-to-kaggle-night'`))[0].id);
await p.click("form input[type=checkbox]");
await click(p, "Create album");
await p.waitForFunction(() => location.search.includes("album="), { timeout: 30000 });
await go(p, new URL(p.url()).pathname + new URL(p.url()).search); // hydrated before uploading
const pi = await p.$("[data-testid=photo-input]"); await pi.uploadFile(...IMG);
ok("photos uploaded", await toast(p, /Added 3 photos/, 60000));
const albumId = (await sql(`select id from gallery_albums where slug='kaggle-night-2026'`))[0].id;
await go(p, "/admin/content?tab=gallery&album=" + albumId);
let items = await p.$$("[data-testid=photo-item]"); ok("3 photo items", items.length === 3);
const before = await p.$$eval("[data-testid=photo-item] img", (i) => i.map((x) => x.alt));
await (await items[1].$('button[aria-label="Move earlier"]')).click(); await sleep(200);
await click(p, "Save order"); ok("order saved", await toast(p, /Order saved/));
const dbOrder = (await sql(`select alt from gallery_photos where album_id=$1 order by sort_order`, [albumId])).map((r) => r.alt);
ok(`reorder persisted (${dbOrder.join(" | ")})`, dbOrder[0] === before[1] && dbOrder[1] === before[0]);
items = await p.$$("[data-testid=photo-item]");
const alt0 = await items[0].$('input[aria-label="Alt text"]'); await alt0.click({ clickCount: 3 }); await alt0.type("Members coding at Kaggle night");
await (await btnInItem(items[0], "Save")).click();
ok("alt saved", await toast(p, /Photo saved/));
items = await p.$$("[data-testid=photo-item]");
await (await btnInItem(items[2], "Delete")).click(); await sleep(150);
await (await btnInItem(items[2], "Confirm")).click();
ok("photo deleted", await toast(p, /Photo deleted/));
ok("db has 2 photos", (await sql(`select count(*)::int n from gallery_photos where album_id=$1`, [albumId]))[0].n === 2);
await shot(p, "s9-content-gallery-dark");

// ---------- home
await sql(`insert into announcements (title, body, pinned, created_by) values ('Welcome to the new website','Everything in one place: **events**, gallery and your ID card.', true, $1)`, [id(2)]);
let h = await page(null); await go(h, "/");
await h.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await sleep(800);
let t = await text(h, "main");
ok("about block from DB", t.includes("Who we are") && t.includes("400+ students"));
ok("live counts", /Active members/.test(t) && /Events held/.test(t));
ok("announcement card", t.includes("Welcome to the new website"));
ok("upcoming event", t.includes("Intro to Kaggle Night"));
ok("committee preview (non-interactive) + link", t.includes("Meet all") && (await h.$$('section[aria-labelledby="com-h"] ol button')).length === 0);
ok("gallery strip", (await h.$$('section[aria-labelledby="gal-h"] [data-marquee-item=main] img')).length === 2);
ok("join CTA anon", t.includes("Join Us"));
await shot(h, "s9-home-dark-anon");
const stats = (await sql(`select * from site_stats()`))[0];
ok(`stats match (${stats.members} members)`, t.includes(String(stats.members)));
let hl = await page(7, { scheme: "light" }); await go(hl, "/"); await hl.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await sleep(800);
ok("join CTA signed in -> dashboard", await hl.evaluate(() => [...document.querySelectorAll("main a")].some((a) => a.textContent.trim() === "Dashboard" && a.getAttribute("href") === "/dashboard")));
await shot(hl, "s9-home-light-member");
// drafts hide from home
await sql(`update events set status='draft' where slug='intro-to-kaggle-night'`);
await go(h, "/"); ok("draft event not on home", !(await text(h, "main")).includes("Intro to Kaggle Night"));
await sql(`update gallery_albums set status='draft' where slug='kaggle-night-2026'`);
await go(h, "/"); ok("draft album photos not on home", (await h.$$('section[aria-labelledby="gal-h"] img')).length === 0);
let g = await page(2); await go(g, "/"); ok("manager doesn't see draft strip on home", (await g.$$('section[aria-labelledby="gal-h"] img')).length === 0);

// ---------- permissions
let pr = await page(10); await go(pr, "/admin/content");
ok("PR: moderation only", !pr.url().includes("denied") && (await text(pr)).includes("Announcements") && !(await pr.$('nav[aria-label="Content sections"]')));
let tr = await page(11); await go(tr, "/admin/content"); ok("treasurer bounced from content", tr.url().includes("denied=1"));

for (const [who, path] of [[null, "/"], [2, "/admin/content?tab=events"], [2, "/admin/content?tab=gallery"], [2, "/admin/content?tab=home"]]) {
  const q = await page(who, { width: 375, height: 800 }); await go(q, path);
  if (path === "/") { await q.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await sleep(800); }
  ok(`${path} no overflow at 375`, !(await q.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
  if (path === "/") await shot(q, "s9-home-375");
}
await done();
