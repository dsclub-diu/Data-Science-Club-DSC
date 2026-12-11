import { BASE, page, shot, ok, done, sql, sleep, errs } from "./lib.mjs";
const go = async (p, path) => {
  const r = await p.goto(BASE + path, { waitUntil: path === "/" ? "networkidle2" : "networkidle0", timeout: 90000 });
  if (path === "/") await sleep(1500);
  return r.status();
};
const ROUTES = [
  [null, "/"], [null, "/committee"], [null, "/events"], [null, "/gallery"], [null, "/join"], [null, "/announcements"], [null, "/privacy"], [null, "/terms"],
  [3, "/join"], [7, "/dashboard"], [7, "/dashboard/profile"], [7, "/dashboard/id-card"], [7, "/dashboard/resources"], [3, "/dashboard/resources"],
  [2, "/dashboard/approvals"], [2, "/dashboard/verify"], [2, "/dashboard/announce"], [2, "/dashboard/email"], [2, "/dashboard/moderation"],
  [1, "/admin/members"], [1, "/admin/positions"], [1, "/admin/committee"], [1, "/admin/content"], [1, "/admin/audit"], [1, "/admin/settings"],
];
for (const scheme of ["dark", "light"]) {
  for (const [who, path] of ROUTES) {
    const p = await page(who, { width: 375, height: 800, scheme });
    const s = await go(p, path);
    await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await sleep(300);
    const over = await p.evaluate(() => {
      const w = window.innerWidth;
      return document.documentElement.scrollWidth > w
        ? [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > w + 1 && getComputedStyle(e).position !== "fixed").slice(0, 3).map((e) => `${e.tagName}.${String(e.className).slice(0, 60)}`)
        : null;
    });
    ok(`${scheme} 375 ${path} as ${who ?? "anon"}: ${s}${over ? " overflow " + over.join(" ; ") : ""}`, s === 200 && !over && !p.url().includes("denied"));
    await p.browserContext().close();
  }
}
// 404
let p = await page(null); const s404 = await go(p, "/no-such-page");
ok("404 page", s404 === 404 && (await p.$eval("main", (m) => m.innerText)).includes("Page not found"));
// error boundary: break an RPC the page needs
await sql(`alter function public.review_queue() rename to review_queue_x`);
p = await page(2); await go(p, "/dashboard/approvals"); await sleep(1500);
ok("error boundary renders", (await p.evaluate(() => document.body.innerText)).includes("Something went wrong"));
await shot(p, "s10-error", false);
await sql(`alter function public.review_queue_x() rename to review_queue`);
await p.click("main button"); // "Try again" (dev overlay may intercept; then reload)
await go(p, "/dashboard/approvals");
ok("recovers after fix", (await p.$eval("main", (m) => m.innerText)).includes("Approvals"));
errs.splice(0, errs.length, ...errs.filter((e) => !/review_queue|approvals/.test(e)));
// Privacy + terms, linked from the footer on every page (public and dashboard)
{
  const p = await page(null); await go(p, "/");
  const links = await p.$$eval('footer nav[aria-label="Footer"] a', (as) => as.map((a) => a.getAttribute("href")));
  ok(`footer links privacy, terms, contact (${links})`, links.includes("/privacy") && links.includes("/terms") && links.includes("mailto:dsclub@diu.edu.bd"));
  await Promise.all([p.waitForNavigation({ waitUntil: "networkidle0" }), p.click('footer a[href="/privacy"]')]);
  await shot(p, "s10-privacy-dark"); const t = await p.$eval("main", (e) => e.innerText);
  ok("privacy covers the data, who sees it, and deletion", ["bKash transaction ID", "student ID", "photo", "Who sees it", "deleted", "dsclub@diu.edu.bd"].every((x) => t.includes(x)));
  await Promise.all([p.waitForNavigation({ waitUntil: "networkidle0" }), p.click('footer a[href="/terms"]')]);
  ok("terms page from footer", p.url().endsWith("/terms") && (await p.$eval("main h1", (e) => e.textContent)) === "Terms");
  const m = await page(7); await go(m, "/dashboard");
  ok("footer on the dashboard too", (await m.$$('footer a[href="/privacy"]')).length === 1);
}
await done();
