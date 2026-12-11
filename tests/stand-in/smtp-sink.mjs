// Minimal SMTP server that accepts everything and appends messages to ./smtp-out.jsonl (cwd).
// Never relays anything. Port: SMTP_SINK_PORT (default 2525).
// Accepts PLAIN/LOGIN (password) and XOAUTH2 (Gmail OAuth2) logins. Each message records the
// mechanism used, and for XOAUTH2 the user and whether a bearer token came along (never the token).
import net from "node:net";
import { appendFileSync, writeFileSync } from "node:fs";
writeFileSync("smtp-out.jsonl", "");
net.createServer((s) => {
  let mode = "cmd", buf = "", auth = null, msg = { from: "", to: [], data: "" };
  s.write("220 sink ESMTP\r\n");
  s.on("data", (chunk) => {
    buf += chunk.toString();
    let i;
    while ((i = buf.indexOf("\r\n")) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 2);
      if (mode === "data") {
        if (line === ".") {
          appendFileSync("smtp-out.jsonl", JSON.stringify({ ...msg, auth }) + "\n");
          msg = { from: "", to: [], data: "" }; mode = "cmd"; s.write("250 OK queued\r\n");
        } else msg.data += line.replace(/^\./, "") + "\n";
        continue;
      }
      const cmd = line.slice(0, 4).toUpperCase();
      if (cmd === "EHLO") s.write("250-sink\r\n250-AUTH PLAIN LOGIN XOAUTH2\r\n250 OK\r\n");
      else if (cmd === "HELO") s.write("250 sink\r\n");
      else if (cmd === "AUTH") {
        const [, mech, arg] = line.split(" ");
        auth = { mech };
        if (mech === "XOAUTH2" && arg) {
          const t = Buffer.from(arg, "base64").toString();
          auth.user = /user=([^\x01]*)/.exec(t)?.[1] ?? null;
          auth.bearer = /auth=Bearer \S+/.test(t);
        }
        s.write("235 OK\r\n");
      }
      else if (cmd === "MAIL") { msg.from = line; s.write("250 OK\r\n"); }
      else if (cmd === "RCPT") { msg.to.push(line); s.write("250 OK\r\n"); }
      else if (cmd === "DATA") { mode = "data"; s.write("354 go\r\n"); }
      else if (cmd === "QUIT") { s.write("221 bye\r\n"); s.end(); }
      else s.write("250 OK\r\n");
    }
  });
}).listen(+(process.env.SMTP_SINK_PORT ?? 2525), () => console.log(`smtp sink on :${process.env.SMTP_SINK_PORT ?? 2525}`));
