"use client";

/** Last-resort boundary (root layout failed): plain HTML, no providers. */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", background: "#07080C", color: "#F5F6F8", display: "grid", placeItems: "center", minHeight: "100vh", margin: 0 }}>
        <div style={{ textAlign: "center", padding: 24 }}>
          <h1 style={{ fontSize: 24 }}>Something went wrong</h1>
          <p style={{ opacity: 0.7 }}>Please try again in a moment.</p>
          <button onClick={reset} style={{ marginTop: 16, padding: "9px 18px", borderRadius: 9999, border: 0, background: "linear-gradient(135deg,#2a8a2b,#1f7f76 48%,#1e6fe8)", color: "#fff", fontWeight: 500, cursor: "pointer", boxShadow: "inset 0 1px 0 rgb(255 255 255/.28), 0 6px 18px -8px rgb(30 111 232/.55)" }}>Try again</button>
        </div>
      </body>
    </html>
  );
}
