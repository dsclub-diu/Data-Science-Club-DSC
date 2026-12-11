// Shared helpers for the browser specs. Run them through `npm run test:e2e`
// (tests/run-e2e.mjs), which starts the stand-in, SMTP sink and Next dev server
// and runs each spec with cwd = tests/.output (screenshots in shots/, mail in
// smtp-out.jsonl).
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const fixture = (name) => join(ROOT, "tests/e2e/fixtures", name);
export const BASE = process.env.E2E_BASE ?? "http://localhost:3123";
export const MOCK = process.env.MOCK ?? "http://127.0.0.1:54329";
/** "dev" when the runner uses `next dev` (--dev), else "prod" (production build). */
export const MODE = process.env.E2E_MODE ?? "prod";
export const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Chrome/Chromium to drive: CHROME_PATH, else the usual install location for this OS. */
function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const candidates = {
    win32: ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"],
    darwin: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium"],
    linux: ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"],
  }[process.platform] ?? [];
  const found = candidates.find((p) => existsSync(p));
  if (!found) throw new Error("Chrome not found: set CHROME_PATH to a Chrome/Chromium executable.");
  return found;
}

mkdirSync("shots", { recursive: true });
export const browser = await puppeteer.launch({ executablePath: chromePath(), headless: "new" });
export const errs = [];
/** A fresh browser context, signed in as seed person `n` (null = visitor). */
export async function page(n, { scheme = "dark", width = 1440, height = 1000 } = {}) {
  const ctx = await browser.createBrowserContext();
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(`${p.url()} ${e.message}`));
  p.on("console", (m) => m.type() === "error" && !/Failed to load resource|404/.test(m.text()) && errs.push(`${p.url()} ${m.text().slice(0, 300)}`));
  await p.setViewport({ width, height });
  await p.emulateMediaFeatures([{ name: "prefers-color-scheme", value: scheme }]);
  if (n) {
    const session = await (await fetch(`${MOCK}/__session?uid=${id(n)}`)).json();
    await p.setCookie({ name: "sb-127-auth-token", value: "base64-" + Buffer.from(JSON.stringify(session)).toString("base64url"), domain: "localhost", path: "/" });
  }
  return p;
}
/** Run SQL on the stand-in as superuser (bypasses RLS). */
/** Drop the app's static public pages (ISR): the specs change the database directly. */
export const purgePublic = () => fetch(`${BASE}/api/e2e/revalidate`, { method: "POST" }).catch(() => {});
await purgePublic(); // each spec starts on a freshly seeded database
export const sql = async (s, params = []) => {
  const rows = await (await fetch(`${MOCK}/__sql`, { method: "POST", body: JSON.stringify({ sql: s, params }) })).json();
  if (!/^\s*select\b[^(]*$/i.test(s)) await purgePublic(); // anything that may write (plain selects don't)
  return rows;
};
export const go = async (p, path) => { const r = await p.goto(BASE + path, { waitUntil: "networkidle0", timeout: 90000 }); return r.status(); };
export const shot = (p, name, full = true) => p.screenshot({ path: `shots/${name}.png`, fullPage: full });
export const text = (p, sel = "main") => p.$eval(sel, (e) => e.innerText.replace(/\s+/g, " ").trim());
export const typeIn = async (p, sel, v) => { await p.$eval(sel, (e) => (e.value = "")); await p.type(sel, v); };
let pass = 0, fail = 0;
export const ok = (name, c) => { if (c) pass++; else fail++; console.log(c ? "PASS" : "FAIL", name); };
/** Print the summary, close the browser, exit non-zero on failures or page errors. */
export const done = async () => {
  console.log(`${pass} passed, ${fail} failed`);
  if (errs.length) console.log("CONSOLE/PAGE ERRORS:\n" + errs.join("\n"));
  await browser.close();
  process.exit(fail ? 1 : 0);
};
