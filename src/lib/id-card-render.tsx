import "server-only";
import { ImageResponse } from "next/og";
import QRCode from "qrcode";
import { building, cardFonts, diuLogo, dsLabLogo, mark, sweLogo } from "@/lib/id-card-assets";

export type CardData = {
  name: string;
  photoUrl: string | null;
  memberCode: string;
  department: string;
  batch: string;
  /** Current committee positions, else ["Member"] / ["Alumni"] (positionLabels, card-positions.ts). */
  positions: string[];
  status: "active" | "alumni";
  validUntil: string | null; // "June 2028"; null = no graduation date, line left out
  verifyUrl: string;
  verifyCode: string;
};

export const CARD_SIZE = { width: 1012, height: 638 } as const; // CR80 ratio, ~300 dpi at 85.6 mm

/** Only fetch photos over https (or our own Storage in dev); anything else falls back to the club mark. */
async function photoDataUrl(url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    const u = new URL(url);
    const own = process.env.NEXT_PUBLIC_SUPABASE_URL && u.origin === new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin;
    if (u.protocol !== "https:" && !own) return null;
    const res = await fetch(u, { signal: AbortSignal.timeout(5000) });
    const type = res.headers.get("content-type") ?? "";
    // satori decodes PNG and JPEG only.
    if (!res.ok || !/^image\/(png|jpe?g)/.test(type)) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 5_000_000) return null;
    return `data:${type.split(";")[0]};base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}

/** PNG bytes of the member's ID card. Falls back to the club mark if the photo can't be drawn. */
export async function renderIdCard(d: CardData): Promise<Buffer> {
  const [qr, photo] = await Promise.all([
    // Same content (verify URL) and error correction as before; drawn at 180 px, generated at 2x for sharp modules.
    QRCode.toDataURL(d.verifyUrl, { errorCorrectionLevel: "M", margin: 1, width: 360, color: { dark: "#000000", light: "#FFFFFF" } }),
    photoDataUrl(d.photoUrl),
  ]);
  try {
    return await draw(d, qr, photo);
  } catch (e) {
    if (!photo) throw e;
    console.error("[id-card] photo couldn't be drawn, using the club mark:", e instanceof Error ? e.message : e);
    return draw(d, qr, null);
  }
}

// "DIU teal" palette
const AQUA = "rgba(62,224,214,";
const MINT = "#8FF0E8";
const NAME_MAX_W = 430;

/**
 * Name size: 40 px, smaller for long names so it fits in two lines of NAME_MAX_W
 * and never runs into the QR. Widths come from a rough Inter Bold table (em per
 * character, rounded up, plus 6%), so the estimate errs towards wrapping early.
 * The box also clips at two lines as a backstop.
 */
export function nameFontSize(name: string): number {
  const words = name.split(/\s+/).filter(Boolean);
  const em = (w: string) => [...w].reduce((sum, c) => sum + charEm(c), 0) * 1.06;
  for (let size = 40; size > 22; size -= 2) {
    const max = NAME_MAX_W / size, space = 0.27;
    let lines = 1, line = 0;
    for (const w of words) {
      const ww = em(w);
      if (ww > max) { lines = 99; break; }
      if (line && line + space + ww > max) { lines++; line = ww; } else line = line ? line + space + ww : ww;
    }
    if (lines <= 2) return size;
  }
  return 22;
}

function charEm(c: string): number {
  if ("iljI.,:;'!|".includes(c)) return 0.3;
  if ("frt-".includes(c)) return 0.42;
  if ("mwMW".includes(c)) return 0.9;
  if (c >= "A" && c <= "Z") return 0.74;
  if (c >= "0" && c <= "9") return 0.64;
  return 0.6; // lowercase and anything else
}

async function draw(d: CardData, qr: string, photo: string | null): Promise<Buffer> {
  const abs = (style: React.CSSProperties): React.CSSProperties => ({ position: "absolute", display: "flex", ...style });
  const status = d.status === "active"
    ? { label: "Active", color: "#9CF07A", dot: true }
    : { label: "Alumni", color: MINT, dot: false };
  const nameSize = nameFontSize(d.name);
  const field = (label: string, value: React.ReactNode, color = "#FFFFFF") => (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", fontSize: 12, fontWeight: 600, letterSpacing: 2, color: "rgba(255,255,255,0.7)" }}>{label}</div>
      <div style={{ display: "flex", marginTop: 5, fontSize: 21, fontWeight: 600, color }}>{value}</div>
    </div>
  );
  const divider = <div style={{ display: "flex", width: 1, height: 48, background: "rgba(255,255,255,0.3)" }} />;
  const PHOTO = 184, BORDER = 6, RING = 4;

  const img = new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", overflow: "hidden", borderRadius: 28, fontFamily: "Inter", color: "#FFFFFF",
        background: "linear-gradient(225deg, #071C20 0%, #0B3A3D 38%, #137470 72%, #2BC2B8 100%)" }}>
        {/* 2. aqua glow (bottom-left) */}
        <div style={abs({ left: -140, bottom: -200, width: 520, height: 520, borderRadius: 9999, background: `radial-gradient(circle, ${AQUA}0.55), ${AQUA}0) 70%)` })} />
        {/* 3. DIU building, centred, just above the logo row */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={building.url} width={740} height={Math.round((740 / building.width) * building.height)} alt="" style={{ position: "absolute", left: 136, bottom: 70, opacity: 0.26 }} />
        {/* 4. readability scrim */}
        <div style={abs({ left: 0, top: 0, width: "100%", height: "100%", background: "linear-gradient(90deg, rgba(4,22,25,0) 0%, rgba(4,22,25,0.35) 40%, rgba(4,22,25,0.15) 100%)" })} />

        {/* Top-left: mark tile + wordmark */}
        <div style={abs({ left: 44, top: 40, alignItems: "center", gap: 14 })}>
          <div style={{ display: "flex", width: 64, height: 64, borderRadius: 16, background: "#FFFFFF", alignItems: "center", justifyContent: "center" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={mark.url} width={50} height={Math.round((50 / mark.width) * mark.height)} alt="" />
          </div>
          <div style={{ display: "flex", flexDirection: "column", fontSize: 17, fontWeight: 800, lineHeight: 1.12 }}>
            <span>DATA</span><span>SCIENCE</span><span style={{ color: MINT }}>CLUB</span>
          </div>
        </div>

        {/* Top-right */}
        <div style={abs({ right: 44, top: 46, flexDirection: "column", alignItems: "flex-end" })}>
          <div style={{ display: "flex", fontSize: 15, fontWeight: 700, letterSpacing: 6 }}>MEMBER ID</div>
          <div style={{ display: "flex", fontSize: 14, color: "rgba(255,255,255,0.82)", marginTop: 4 }}>Daffodil International University</div>
        </div>

        {/* Photo: 184 circle, 6 px white border, 4 px aqua ring outside */}
        <div style={abs({ left: 44 - RING, top: 210 - RING, width: PHOTO + 2 * RING, height: PHOTO + 2 * RING, borderRadius: 9999, background: `${AQUA}0.6)`, alignItems: "center", justifyContent: "center" })}>
          <div style={{ display: "flex", width: PHOTO, height: PHOTO, borderRadius: 9999, border: `${BORDER}px solid #FFFFFF`, background: "#FFFFFF", overflow: "hidden", alignItems: "center", justifyContent: "center" }}>
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photo} width={PHOTO - 2 * BORDER} height={PHOTO - 2 * BORDER} style={{ objectFit: "cover" }} alt="" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={mark.url} width={Math.round(PHOTO * 0.78)} height={Math.round(PHOTO * 0.78 * (mark.height / mark.width))} alt="" />
            )}
          </div>
        </div>

        {/* Text block */}
        <div style={abs({ left: 266, top: 200, width: NAME_MAX_W, flexDirection: "column" })}>
          <div style={{ display: "flex", fontSize: nameSize, fontWeight: 700, letterSpacing: -0.5, lineHeight: 1.1, maxWidth: NAME_MAX_W, maxHeight: Math.ceil(nameSize * 1.1 * 2) + 2, overflow: "hidden", wordBreak: "break-word" }}>{d.name}</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10, maxWidth: NAME_MAX_W }}>
            {d.positions.map((p) => (
              <div key={p} style={{ display: "flex", padding: "5px 14px", borderRadius: 9999, background: `${AQUA}0.18)`, border: "1px solid rgba(143,240,232,0.6)", color: "#BFFAF5", fontSize: 16, fontWeight: 600 }}>{p}</div>
            ))}
          </div>
          <div style={{ display: "flex", marginTop: 18, fontSize: 28, fontWeight: 600, letterSpacing: 1.5 }}>{d.memberCode}</div>
          <div style={{ display: "flex", gap: 40, marginTop: 20 }}>
            {field("DEPARTMENT", d.department)}
            {field("BATCH", d.batch)}
            {field("STATUS", (
              <div style={{ display: "flex", alignItems: "center" }}>
                {status.dot && <div style={{ display: "flex", width: 10, height: 10, marginRight: 8, marginTop: 1, borderRadius: 9999, background: status.color }} />}
                <span>{status.label}</span>
              </div>
            ), status.color)}
          </div>
        </div>

        {/* Valid until */}
        {d.validUntil && (
          <div style={abs({ left: 44, bottom: 118, fontSize: 16, color: "rgba(255,255,255,0.9)" })}>
            Valid until&nbsp;<span style={{ fontWeight: 700, color: "#FFFFFF" }}>{d.validUntil}</span>
          </div>
        )}

        {/* QR + verify code */}
        <div style={abs({ right: 44, top: 196, flexDirection: "column", alignItems: "center" })}>
          <div style={{ display: "flex", width: 212, height: 212, padding: 16, borderRadius: 18, background: "#FFFFFF" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr} width={180} height={180} alt="" />
          </div>
          <div style={{ display: "flex", marginTop: 12, fontFamily: "JetBrains Mono", fontSize: 13, fontWeight: 500, letterSpacing: 2.5, color: "rgba(255,255,255,0.85)" }}>{d.verifyCode}</div>
        </div>

        {/* Logo row, straight on the teal */}
        <div style={abs({ left: 0, bottom: 0, width: 1012, height: 92, alignItems: "center", justifyContent: "space-around", padding: "0 60px" })}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={diuLogo.url} height={50} width={Math.round((50 / diuLogo.height) * diuLogo.width)} alt="" />
          {divider}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={sweLogo.url} height={54} width={Math.round((54 / sweLogo.height) * sweLogo.width)} alt="" />
          {divider}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={dsLabLogo.url} height={52} width={Math.round((52 / dsLabLogo.height) * dsLabLogo.width)} alt="" />
        </div>
      </div>
    ),
    { ...CARD_SIZE, fonts: cardFonts },
  );
  return Buffer.from(await img.arrayBuffer());
}
