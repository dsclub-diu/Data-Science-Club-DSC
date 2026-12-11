import "server-only";
import { ImageResponse } from "next/og";
import QRCode from "qrcode";
import { BRAND_LOGO_DATA_URL, BRAND_LOGO_SIZE } from "@/lib/brand-logo";

export type CardData = {
  name: string;
  photoUrl: string | null;
  memberCode: string;
  department: string;
  batch: string;
  position: string | null;
  status: "active" | "alumni";
  validUntil: string; // "June 2028"
  verifyUrl: string;
  verifyCode: string;
};

export const CARD_SIZE = { width: 1012, height: 638 } as const; // CR80 ratio, ~300 dpi at 85.6 mm

const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

/** Only fetch photos over https (or our own Storage in dev); anything else falls back to initials. */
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

/** PNG bytes of the member's ID card. Falls back to initials if the photo can't be drawn. */
export async function renderIdCard(d: CardData): Promise<Buffer> {
  const [qr, photo] = await Promise.all([
    QRCode.toDataURL(d.verifyUrl, { errorCorrectionLevel: "M", margin: 1, width: 220, color: { dark: "#07080C", light: "#FFFFFF" } }),
    photoDataUrl(d.photoUrl),
  ]);
  try {
    return await draw(d, qr, photo);
  } catch (e) {
    if (!photo) throw e;
    console.error("[id-card] photo couldn't be drawn, using initials:", e instanceof Error ? e.message : e);
    return draw(d, qr, null);
  }
}

async function draw(d: CardData, qr: string, photo: string | null): Promise<Buffer> {
  const statusColor = d.status === "active" ? "#6CCB4A" : "#5B9BFF";
  const logoH = 84;
  const logoW = Math.round((BRAND_LOGO_SIZE.width / BRAND_LOGO_SIZE.height) * logoH);

  const img = new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#07080C", color: "#F5F6F8", fontFamily: "Noto Sans", position: "relative" }}>
        <div style={{ position: "absolute", top: -160, right: -120, width: 520, height: 520, borderRadius: 9999, background: "radial-gradient(circle, rgba(30,111,232,0.35), rgba(7,8,12,0) 70%)", display: "flex" }} />
        <div style={{ position: "absolute", bottom: -200, left: -140, width: 560, height: 560, borderRadius: 9999, background: "radial-gradient(circle, rgba(108,203,74,0.25), rgba(7,8,12,0) 70%)", display: "flex" }} />
        <div style={{ display: "flex", height: 10, width: "100%", background: "linear-gradient(90deg, #6CCB4A, #1E6FE8)" }} />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "28px 44px 0" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={BRAND_LOGO_DATA_URL} width={logoW} height={logoH} alt="" />
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
            <div style={{ fontSize: 20, letterSpacing: 6, color: "#9CA3AF" }}>MEMBER ID</div>
            <div style={{ fontSize: 16, color: "#9CA3AF" }}>Daffodil International University</div>
          </div>
        </div>
        <div style={{ display: "flex", flex: 1, padding: "28px 44px 32px", gap: 40, alignItems: "center" }}>
          <div style={{ display: "flex", width: 220, height: 220, borderRadius: 9999, border: `6px solid ${statusColor}`, overflow: "hidden", alignItems: "center", justifyContent: "center", background: "#1F2937", flexShrink: 0 }}>
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photo} width={208} height={208} style={{ objectFit: "cover" }} alt="" />
            ) : (
              <div style={{ fontSize: 80, color: "#E5E7EB", display: "flex" }}>{initials(d.name)}</div>
            )}
          </div>
          <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: d.name.length > 22 ? 40 : 48, lineHeight: 1.1, color: "#FFFFFF", display: "flex" }}>{d.name}</div>
            <div style={{ fontSize: 26, color: "#5B9BFF", marginTop: 8, display: "flex" }}>{d.position ?? "Member"}</div>
            <div style={{ fontSize: 34, letterSpacing: 2, marginTop: 18, fontFamily: "Noto Sans", display: "flex" }}>{d.memberCode}</div>
            <div style={{ display: "flex", gap: 28, marginTop: 18, fontSize: 20, color: "#D1D5DB" }}>
              <div style={{ display: "flex", flexDirection: "column" }}>
                <span style={{ fontSize: 14, color: "#9CA3AF", letterSpacing: 2 }}>DEPARTMENT</span>
                <span>{d.department}</span>
              </div>
              <div style={{ display: "flex", flexDirection: "column" }}>
                <span style={{ fontSize: 14, color: "#9CA3AF", letterSpacing: 2 }}>BATCH</span>
                <span>{d.batch}</span>
              </div>
              <div style={{ display: "flex", flexDirection: "column" }}>
                <span style={{ fontSize: 14, color: "#9CA3AF", letterSpacing: 2 }}>STATUS</span>
                <span style={{ color: statusColor }}>{d.status === "active" ? "Active" : "Alumni"}</span>
              </div>
            </div>
            <div style={{ fontSize: 20, marginTop: 18, color: "#F5F6F8", display: "flex" }}>Valid until {d.validUntil}</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", flexShrink: 0 }}>
            <div style={{ display: "flex", background: "#FFFFFF", padding: 10, borderRadius: 16 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qr} width={200} height={200} alt="" />
            </div>
            <div style={{ fontSize: 15, letterSpacing: 2, color: "#9CA3AF", marginTop: 10, display: "flex" }}>{d.verifyCode}</div>
          </div>
        </div>
      </div>
    ),
    { ...CARD_SIZE },
  );
  return Buffer.from(await img.arrayBuffer());
}
