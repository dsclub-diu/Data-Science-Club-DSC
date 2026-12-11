#!/usr/bin/env node
// One-time helper: get a Gmail OAuth2 refresh token for sending mail as
// dsclub@diu.edu.bd over SMTP (see NOTES-OVERNIGHT.md, "Gmail OAuth2").
//
//   npm run gmail:token              opens the consent page in your browser
//   npm run gmail:token -- --no-open just prints the URL (open it yourself)
//
// Needs the Desktop-app OAuth client: GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET,
// taken from the environment, else from .env.local (read only), else asked for.
// The refresh token is printed to this terminal only. Nothing is written to disk.
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import http from "node:http";
import { createInterface } from "node:readline/promises";

const SCOPE = "https://mail.google.com/";
const EXPECTED_ACCOUNT = "dsclub@diu.edu.bd";
const TIMEOUT_MS = 5 * 60_000;

// Google's endpoints. GMAIL_OAUTH_TEST_BASE (loopback only) swaps them for a local fake in tests.
const testBase = (() => {
  const v = process.env.GMAIL_OAUTH_TEST_BASE;
  if (!v) return null;
  const u = new URL(v);
  if (u.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(u.hostname)) throw new Error("GMAIL_OAUTH_TEST_BASE must be a loopback http URL.");
  return v.replace(/\/$/, "");
})();
const AUTH_URL = testBase ? `${testBase}/auth` : "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = testBase ? `${testBase}/token` : "https://oauth2.googleapis.com/token";
const PROFILE_URL = testBase ? `${testBase}/profile` : "https://gmail.googleapis.com/gmail/v1/users/me/profile";

const noOpen = process.argv.includes("--no-open");

function fromEnvLocal(name) {
  if (!existsSync(".env.local")) return "";
  const line = readFileSync(".env.local", "utf8").split(/\r?\n/).find((l) => l.startsWith(`${name}=`));
  return line ? line.slice(name.length + 1).trim().replace(/^["']|["']$/g, "") : "";
}

async function ask(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try { return (await rl.question(question)).trim(); } finally { rl.close(); }
}

function openBrowser(url) {
  const [cmd, args] =
    process.platform === "win32" ? ["rundll32", ["url.dll,FileProtocolHandler", url]]
    : process.platform === "darwin" ? ["open", [url]]
    : ["xdg-open", [url]];
  try { spawn(cmd, args, { stdio: "ignore", detached: true }).unref(); return true; } catch { return false; }
}

const b64url = (buf) => buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function main() {
  const clientId = process.env.GMAIL_CLIENT_ID?.trim() || fromEnvLocal("GMAIL_CLIENT_ID") || (await ask("OAuth client ID: "));
  const clientSecret = process.env.GMAIL_CLIENT_SECRET?.trim() || fromEnvLocal("GMAIL_CLIENT_SECRET") || (await ask("OAuth client secret: "));
  if (!clientId || !clientSecret) throw new Error("Client ID and secret are required (Google Cloud Console → APIs & Services → Credentials).");

  const state = b64url(randomBytes(24));
  const verifier = b64url(randomBytes(48));
  const challenge = b64url(createHash("sha256").update(verifier).digest());

  // Loopback redirect on a free port (Desktop-app clients accept any 127.0.0.1 port).
  const server = http.createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const redirectUri = `http://127.0.0.1:${server.address().port}/oauth2callback`;

  const authUrl = `${AUTH_URL}?${new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: SCOPE,
    access_type: "offline", // ask for a refresh token
    prompt: "consent", // always return one, even if approved before
    login_hint: EXPECTED_ACCOUNT,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  })}`;

  console.log(`\nSign in as ${EXPECTED_ACCOUNT} and allow access.`);
  if (noOpen || !openBrowser(authUrl)) console.log("Open this URL in your browser:\n");
  else console.log("Your browser should open. If it doesn't, open this URL:\n");
  console.log(`${authUrl}\n`);
  console.log(`Waiting for Google to redirect to ${redirectUri} (5 minutes)…`);

  const code = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out waiting for the consent page.")), TIMEOUT_MS);
    server.on("request", (req, res) => {
      const u = new URL(req.url ?? "/", redirectUri);
      if (u.pathname !== "/oauth2callback") { res.writeHead(404).end(); return; }
      const finish = (status, msg) => res.writeHead(status, { "content-type": "text/html; charset=utf-8" }).end(`<!doctype html><title>DSC mail setup</title><p style="font:16px system-ui;margin:3rem">${msg}</p>`);
      if (u.searchParams.get("state") !== state) { finish(400, "State mismatch. Close this tab and run the script again."); return; }
      const err = u.searchParams.get("error");
      clearTimeout(timer);
      if (err) { finish(400, `Google said: ${err}. You can close this tab.`); reject(new Error(`Consent failed: ${err}${err === "access_denied" ? " (cancelled, or blocked by the Workspace admin)" : ""}`)); return; }
      finish(200, "Done. Return to the terminal; you can close this tab.");
      resolve(u.searchParams.get("code"));
    });
  }).finally(() => server.close());

  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code", code_verifier: verifier }),
  });
  const tok = await res.json().catch(() => ({}));
  if (!res.ok || !tok.access_token) throw new Error(`Token exchange failed: ${tok.error ?? res.status}${tok.error_description ? `: ${tok.error_description}` : ""}`);
  if (!tok.refresh_token) throw new Error("Google returned no refresh token. Remove the app at https://myaccount.google.com/permissions and run this again.");
  if (tok.scope && !tok.scope.split(" ").includes(SCOPE)) console.warn(`\nWarning: granted scope is "${tok.scope}", not ${SCOPE}; SMTP sending needs ${SCOPE}.`);

  // Which account approved it? SMTP_USER must be that address.
  let account = null;
  try {
    const p = await fetch(PROFILE_URL, { headers: { authorization: `Bearer ${tok.access_token}` } });
    if (p.ok) account = (await p.json()).emailAddress ?? null;
  } catch { /* the token is still fine; just can't confirm the account */ }
  if (account && account.toLowerCase() !== EXPECTED_ACCOUNT) console.warn(`\nWarning: this token belongs to ${account}, not ${EXPECTED_ACCOUNT}. Set SMTP_USER=${account} or run again signed in as ${EXPECTED_ACCOUNT}.`);

  console.log(`\nAuthorised${account ? ` as ${account}` : ""}. Put these in .env.local (and Vercel → Settings → Environment Variables):\n`);
  console.log(`GMAIL_CLIENT_ID=${clientId}`);
  console.log("GMAIL_CLIENT_SECRET=<the client secret you used>");
  console.log(`GMAIL_REFRESH_TOKEN=${tok.refresh_token}`);
  console.log(`SMTP_USER=${account ?? EXPECTED_ACCOUNT}`);
  console.log("\nTreat the refresh token like a password: it lets anyone send mail as this account.");
}

main().catch((e) => { console.error(`\n${e.message}`); process.exit(1); });
