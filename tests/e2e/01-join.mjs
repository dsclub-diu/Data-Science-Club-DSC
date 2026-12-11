import { page, go, shot, text, ok, done, sql, id, sleep } from "./lib.mjs";
const lbl = (p, label) => p.evaluateHandle((l) => { const la = [...document.querySelectorAll("label")].find((x) => x.textContent.trim().startsWith(l)); return document.getElementById(la.htmlFor); }, label);
const fillBy = async (p, label, v) => { const h = await lbl(p, label); await h.focus(); await p.keyboard.down("Control"); await p.keyboard.press("A"); await p.keyboard.up("Control"); await p.keyboard.press("Backspace"); await h.type(v); };

// signed out
let p = await page(null);
ok("join 200 signed out", (await go(p, "/join")) === 200);
ok("sign-in prompt", (await text(p)).includes("Sign in with Google"));

// new applicant: validation then submit
p = await page(3);
await go(p, "/join");
await shot(p, "s1-join-form-dark");
ok("fee + bKash number shown", (await text(p)).includes("৳205") && (await text(p)).includes("01700000000"));
await p.click("form button[type=submit]"); await sleep(400);
const errsShown = await p.$$eval("form [aria-invalid=true]", (els) => els.length);
ok(`empty submit shows field errors (${errsShown})`, errsShown >= 6);
await fillBy(p, "Student ID", "221-15-0003");
const gmail = (await sql(`select email from auth.users where id=$1`, [id(3)]))[0].email;
ok(`email prefilled with the Google email (${gmail})`, (await (await lbl(p, "Email")).evaluate((e) => e.value)) === gmail);
await fillBy(p, "Email", "nadia@not-an-email");
await fillBy(p, "Department", "CSE");
await fillBy(p, "Batch", "61");
const month = await lbl(p, "Expected graduation"); await month.evaluate((e) => { e.focus(); });
await p.evaluate((el) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(el, "2028-06"); el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); }, month);
await fillBy(p, "Your bKash number", "+8801812345678");
await fillBy(p, "Transaction ID", "abc12345xy");
await p.click("input[value=nlp] + span");
await p.click("form button[type=submit]"); await sleep(500);
const emailErr = await p.evaluate(() => document.querySelector("[aria-invalid=true]")?.closest("div")?.innerText);
ok(`bad email format rejected client-side (${emailErr?.replace(/\s+/g, " ")})`, /valid email/.test(emailErr ?? ""));
await fillBy(p, "Email", "Nadia.Rahman@Gmail.com"); // any provider is fine
await p.click("form button[type=submit]"); await sleep(400);
ok("consent required", (await text(p)).includes("Please agree to continue."));
await p.click("input[name=consent]");
await shot(p, "s1-join-filled-dark");
await Promise.all([p.waitForNavigation({ waitUntil: "networkidle0", timeout: 60000 }).catch(() => {}), p.click("form button[type=submit]")]);
await sleep(800);
ok(`redirected to dashboard (${p.url()})`, p.url().endsWith("/dashboard"));
const row = (await sql(`select status, bkash_trxid, bkash_number, expected_graduation::text g, interests, fee_amount, university_email from members where id=$1`, [id(3)]))[0];
ok(`non-DIU email stored, lower-cased (${row?.university_email})`, row?.university_email === "nadia.rahman@gmail.com");
ok(`row stored normalised ${JSON.stringify(row)}`, row?.status === "pending" && row.bkash_trxid === "ABC12345XY" && row.bkash_number === "01812345678" && row.g === "2028-06-01" && row.interests.includes("nlp"));
ok("dashboard timeline", /Submitted.*Payment verified.*In progress.*Approved.*Waiting/.test(await text(p)));
await shot(p, "s1-dashboard-pending-dark");
await go(p, "/join");
ok("join shows received", (await text(p)).includes("Application received"));

// duplicate student id from another account
p = await page(6); // rejected user
await go(p, "/join");
ok("rejected sees reason + Apply again", (await text(p)).includes("TrxID not found in our bKash statement") && (await text(p)).includes("Apply again"));
await fillBy(p, "Student ID", "221-15-0003"); // taken by Nadia now
await p.click("input[name=consent]");
await p.click("form button[type=submit]"); await sleep(2500);
ok("duplicate student ID -> field error", (await text(p)).includes("already registered to another account"));
await fillBy(p, "Student ID", "221-15-0006");
await fillBy(p, "Transaction ID", "NEWTRX1234");
await Promise.all([p.waitForNavigation({ waitUntil: "networkidle0", timeout: 60000 }).catch(() => {}), p.click("form button[type=submit]")]);
const r6 = (await sql(`select status, rejection_reason, bkash_trxid from members where id=$1`, [id(6)]))[0];
ok(`re-applied -> pending ${JSON.stringify(r6)}`, r6.status === "pending" && r6.rejection_reason === null && r6.bkash_trxid === "NEWTRX1234");

// member + dashboard states
p = await page(7, { scheme: "light" });
await go(p, "/dashboard");
ok("active member dashboard shows code", (await text(p)).includes("DSC-2026-0001"));
await shot(p, "s1-dashboard-member-light");
await go(p, "/join");
ok("member sees You're a member", (await text(p)).includes("You're a member"));
// Suspended members have no Dashboard: /dashboard sends them home (no auto-redirect to /join);
// /join itself shows the status.
p = await page(12); await go(p, "/dashboard");
ok(`suspended -> home (${p.url()})`, new URL(p.url()).pathname === "/");
await go(p, "/join");
ok("suspended: /join shows status", (await text(p)).includes("Membership suspended"));

// mobile 375
p = await page(3, { width: 375, height: 800 }); await sql(`delete from members where id=$1`, [id(3)]);
await go(p, "/join");
const overflow = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
ok("join no horizontal overflow at 375", !overflow);
await shot(p, "s1-join-375");
p = await page(4, { width: 375, height: 800, scheme: "light" }); await go(p, "/dashboard");
ok("dashboard no overflow at 375", !(await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
await shot(p, "s1-dashboard-375-light");
await done();
