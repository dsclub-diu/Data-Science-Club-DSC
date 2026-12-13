// Browser end-to-end runner. Everything is local and fake: a PGlite-backed
// Supabase stand-in (real migrations, RLS and functions), an SMTP sink that
// only writes to a file, and `next dev` pointed at them. No real Supabase
// project, email or secret is ever used.
//
//   npm run test:e2e                     all specs, in order
//   npm run test:e2e -- 04 12            only specs whose file name contains "04" or "12"
//   npm run test:e2e -- --keep           leave the servers running afterwards (Ctrl+C to stop)
//   npm run test:e2e -- --dev            use `next dev` instead of a production build (faster start,
//                                        but first-time compiles can swallow clicks: expect flakes)
//   npm run test:e2e -- --no-build       reuse the last e2e build (.next-e2e/) if the app hasn't changed
//
// Each spec gets a freshly migrated and seeded database. Output (screenshots,
// captured mail, server logs) goes to tests/.output/ (git-ignored).
// Needs Chrome/Chromium (set CHROME_PATH if it isn't in the usual place) and
// free ports 3123, 54329 and 2525.
import { spawn, spawnSync } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "tests/.output");
const E2E = join(ROOT, "tests/e2e");
const STAND_IN = join(ROOT, "tests/stand-in");
const NEXT_PORT = 3123, MOCK_PORT = 54329, SMTP_PORT = 2525;
const BASE = `http://localhost:${NEXT_PORT}`;
const MOCK = `http://127.0.0.1:${MOCK_PORT}`;

// Fake values matching the stand-in (tests/stand-in/pgrest.mjs) and the SMTP sink.
const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: MOCK,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "test-publishable",
  SUPABASE_SECRET_KEY: "test-secret",
  SMTP_HOST: "127.0.0.1", SMTP_PORT: String(SMTP_PORT), SMTP_USER: "dsclub@example.test",
  // Gmail OAuth2 (what production uses), against the stand-in's fake token endpoint. SMTP_PASS is set
  // too, to check that OAuth wins when both are configured.
  GMAIL_CLIENT_ID: "e2e-client.apps.googleusercontent.com", GMAIL_CLIENT_SECRET: "e2e-client-secret",
  GMAIL_REFRESH_TOKEN: "1//e2e-refresh-token", GMAIL_TOKEN_URL: `${MOCK}/__oauth/token`, SMTP_PASS: "x",
  // Specs change the database directly between page loads, so public pages must not be cached here.
  PUBLIC_CACHE_SECONDS: process.env.E2E_PUBLIC_CACHE_SECONDS || "0",
  MAIL_FROM: "DSC Test <no-reply@example.test>",
  CRON_SECRET: "test-cron-secret-0123456789",
  SITE_URL: process.env.E2E_SITE_URL || BASE, DAILY_SEND_LIMIT: "450",
  NEXT_TELEMETRY_DISABLED: "1",
};

const args = process.argv.slice(2);
const keep = args.includes("--keep");
const dev = args.includes("--dev");
const skipBuild = args.includes("--no-build");
// Own output folders: never .next (build) or .next-dev (npm run dev), so a running dev server is unaffected.
// --webpack: build with webpack instead of turbopack (bundle-size comparisons); own output folder.
const webpack = process.argv.includes("--webpack");
const DIST = dev ? ".next-e2e-dev" : webpack ? ".next-e2e-webpack" : ".next-e2e";
const filters = args.filter((a) => !a.startsWith("--"));
const specs = readdirSync(E2E).filter((f) => /^\d\d-.*\.mjs$/.test(f)).sort()
  .filter((f) => !filters.length || filters.some((x) => f.includes(x)));
if (!specs.length) { console.error(`No spec matches ${filters.join(", ")}`); process.exit(2); }

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, "shots"), { recursive: true });

// next build and next dev rewrite tsconfig.json/next-env.d.ts for the e2e distDir.
// Snapshot them now and put them back after the build and when the run ends.
const projectFiles = ["tsconfig.json", "next-env.d.ts"].map((f) => [join(ROOT, f), existsSync(join(ROOT, f)) ? readFileSync(join(ROOT, f)) : null]);
function restoreProjectFiles() { for (const [f, data] of projectFiles) if (data) writeFileSync(f, data); }

const children = new Set();
function start(name, file, argv, { env = {}, cwd = OUT, readyText } = {}) {
  const log = createWriteStream(join(OUT, `${name}.log`));
  const child = spawn(process.execPath, [file, ...argv], {
    cwd, env: { ...process.env, ...ENV, ...env }, stdio: ["ignore", "pipe", "pipe"],
    detached: process.platform !== "win32",
  });
  children.add(child);
  child.on("exit", () => children.delete(child));
  child.stdout.pipe(log); child.stderr.pipe(log);
  const ready = readyText
    ? new Promise((res, rej) => {
        const t = setTimeout(() => rej(new Error(`${name} didn't start in time; see tests/.output/${name}.log`)), 180_000);
        child.stdout.on("data", (d) => { if (d.toString().includes(readyText)) { clearTimeout(t); res(); } });
        child.on("exit", (code) => rej(new Error(`${name} exited (${code}); see tests/.output/${name}.log`)));
      })
    : Promise.resolve();
  return { child, ready };
}

function stop(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
}
const stopAll = () => { for (const c of [...children]) stop(c); };
process.on("SIGINT", () => { stopAll(); restoreProjectFiles(); process.exit(130); });

async function portFree(port) {
  try { await fetch(`http://127.0.0.1:${port}`, { signal: AbortSignal.timeout(1000) }); return false; } catch (e) { return e.cause?.code === "ECONNREFUSED"; }
}

async function startStandIn() {
  const s = start("stand-in", join(STAND_IN, "pgrest.mjs"), [join(ROOT, "supabase/migrations"), String(MOCK_PORT)], { readyText: "stand-in on" });
  await s.ready;
  const seed = spawnSync(process.execPath, [join(STAND_IN, "seed.mjs")], { env: { ...process.env, MOCK }, encoding: "utf8" });
  if (seed.status !== 0) throw new Error(`seed failed:\n${seed.stderr || seed.stdout}`);
  return s.child;
}

function runSpec(file) {
  return new Promise((res) => {
    const child = spawn(process.execPath, [join(E2E, file)], { cwd: OUT, env: { ...process.env, E2E_BASE: BASE, MOCK, E2E_MODE: dev ? "dev" : "prod" }, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    const onData = (d) => { out += d; process.stdout.write(d.toString().split("\n").filter((l) => l && !l.startsWith("PASS")).map((l) => `   ${l}\n`).join("")); };
    child.stdout.on("data", onData); child.stderr.on("data", onData);
    child.on("exit", (code) => {
      const m = out.match(/(\d+) passed, (\d+) failed/);
      res({ file, code, passed: m ? +m[1] : 0, failed: m ? +m[2] : 0 });
    });
  });
}

const results = [];
try {
  for (const p of [NEXT_PORT, MOCK_PORT, SMTP_PORT]) if (!(await portFree(p))) throw new Error(`Port ${p} is in use. Stop whatever is running there first.`);

  await start("smtp-sink", join(STAND_IN, "smtp-sink.mjs"), [], { env: { SMTP_SINK_PORT: String(SMTP_PORT) }, readyText: "smtp sink on" }).ready;
  let standIn = await startStandIn();

  const nextBin = join(ROOT, "node_modules/next/dist/bin/next");
  const nextEnv = { ...process.env, ...ENV, E2E_DIST_DIR: DIST };
  if (dev) {
    console.log(`Starting next dev on :${NEXT_PORT} (first page compiles can take a minute)…`);
  } else if (!skipBuild) {
    console.log("Building the app with test env (next build, ~1–2 min)…");
    const b = spawnSync(process.execPath, [nextBin, "build", ...(webpack ? [] : ["--turbopack"])], { cwd: ROOT, env: nextEnv, encoding: "utf8" });
    restoreProjectFiles();
    writeFileSync(join(OUT, "build.log"), (b.stdout ?? "") + (b.stderr ?? ""));
    if (b.status !== 0) throw new Error("next build failed; see tests/.output/build.log");
  }
  if (!dev) console.log(`Starting next start on :${NEXT_PORT}…`);
  start("next", nextBin, [dev ? "dev" : "start", "-p", String(NEXT_PORT)], { cwd: ROOT, env: { E2E_DIST_DIR: DIST } });
  for (let i = 0; ; i++) {
    try { if ((await fetch(`${BASE}/join`, { signal: AbortSignal.timeout(60_000) })).ok) break; } catch {}
    if (i > 90) throw new Error("next dev didn't come up; see tests/.output/next.log");
    await new Promise((r) => setTimeout(r, 2000));
  }

  for (const [i, file] of specs.entries()) {
    if (i > 0) { stop(standIn); await new Promise((r) => setTimeout(r, 500)); standIn = await startStandIn(); }
    console.log(`\n▶ ${file}`);
    const r = await runSpec(file);
    results.push(r);
  }
} catch (e) {
  console.error(`\n${e.message}`);
  results.push({ file: "(runner)", code: 1, passed: 0, failed: 1 });
} finally {
  console.log("\nSummary");
  for (const r of results) console.log(`  ${r.code === 0 ? "ok  " : "FAIL"} ${r.file}: ${r.passed} passed, ${r.failed} failed${r.code && !r.failed ? ` (exit ${r.code})` : ""}`);
  console.log(`Screenshots and logs: tests/.output/`);
  if (keep) console.log(`--keep: servers still running (app ${BASE}, stand-in ${MOCK}). Ctrl+C to stop.`);
  else stopAll();
  restoreProjectFiles();
}
if (!keep) process.exit(results.every((r) => r.code === 0) ? 0 : 1);
