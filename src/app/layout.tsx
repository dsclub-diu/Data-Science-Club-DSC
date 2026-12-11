import type { Metadata } from "next";
import { Suspense } from "react";
import { Inter, Space_Grotesk } from "next/font/google";
import { IdleGuard } from "@/components/idle-guard";
import { Navbar } from "@/components/navbar";
import { PhotoChoicePrompt } from "@/components/profile/photo-choice-prompt";
import { SignedOutNotice } from "@/components/signed-out-notice";
import { SiteFooter } from "@/components/site-footer";
import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { Watermark } from "@/components/watermark";
import { getSession } from "@/lib/auth";
import { getSiteSettings } from "@/lib/membership-server";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const spaceGrotesk = Space_Grotesk({ variable: "--font-space-grotesk", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Data Science Club · DIU", template: "%s · DSC DIU" },
  description: "Data Science Club, Daffodil International University. In data we trust.",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const { user, profile } = await getSession();
  const settings = user ? await getSiteSettings() : null;
  return (
    // Font variables must live on <html>: globals.css applies font-sans there.
    <html lang="en" className={`${inter.variable} ${spaceGrotesk.variable}`} suppressHydrationWarning>
      <body className="min-h-dvh antialiased">
        <ThemeProvider>
          <Watermark />
          <Navbar />
          {children}
          <SiteFooter />
          <Toaster richColors closeButton position="top-center" />
          <Suspense fallback={null}><SignedOutNotice /></Suspense>
          {user && settings && <IdleGuard timeoutMinutes={settings.idle_timeout_minutes} />}
          {profile?.pending_avatar_url && (
            <PhotoChoicePrompt name={profile.full_name} current={profile.avatar_url} club={profile.pending_avatar_url} />
          )}
        </ThemeProvider>
      </body>
    </html>
  );
}
