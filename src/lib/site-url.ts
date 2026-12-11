/** Absolute site origin for links in emails and QR codes (no trailing slash). */
export function siteUrl(): string {
  const raw = process.env.SITE_URL || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000");
  return raw.replace(/\/+$/, "");
}

/**
 * Origin for every link in emails (buttons, footer, profile/dashboard links):
 * EMAIL_SITE_URL, default the live site, so mail sent from localhost still links
 * to the real site. App redirects keep using siteUrl().
 */
export function emailSiteUrl(): string {
  return (process.env.EMAIL_SITE_URL || "https://dsclub-diu.vercel.app").replace(/\/+$/, "");
}
