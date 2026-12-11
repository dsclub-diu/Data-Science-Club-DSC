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
await setVal(p, "#ev-start", "2027-01-20T15:00"); await setVal(p, "#ev-end", "2027-01-20T18:00");
await p.type("#ev-sum", "Team up and try your first competition.");
await p.type("#ev-loc", "DIU Smart City, Room 712");
await p.select("#ev-status", "published");
const ci = await p.$("[data-testid=cover-input]"); await ci.uploadFile(IMG[2]);
await p.waitForFunction(() => document.querySelector("[role=dialog]")?.innerText.includes("Replace"), { timeout: 30000 });
await click(p, "Create event", "[role=dialog]"); ok("event created", await toast(p, /Event published/));
const ev = (await sql(`select starts_at, cover_image_url from events where slug='intro-to-kaggle-night'`))[0];
ok(`Dhaka time stored as UTC (${new Date(ev.starts_at).toISOString()})`, new Date(ev.starts_at).toISOString() === "2027-01-20T09:00:00.000Z");
ok("cover in event-covers bucket", /\/storage\/v1\/object\/public\/event-covers\/intro-to-kaggle-night\//.test(ev.cover_image_url));
ok("cover served", (await fetch(ev.cover_image_url)).status === 200);
// slug clash
await go(p, "/admin/content"); await click(p, "New event"); await sleep(300);
await p.type("#ev-title", "Intro to Kaggle Night"); await setVal(p, "#ev-start", "2027-02-01T10:00");
await click(p, "Create event", "[role=dialog]"); ok("duplicate slug message", await toast(p, /slug is already used/));
await p.keyboard.press("Escape");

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
ok("gallery strip", (await h.$$('section[aria-labelledby="gal-h"] img')).length === 2);
ok("join CTA anon", t.includes("Apply for membership"));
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
