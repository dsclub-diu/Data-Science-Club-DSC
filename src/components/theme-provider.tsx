"use client";

import { ThemeProvider as NextThemesProvider } from "next-themes";

/** Follows the OS setting by default; an explicit choice is saved in localStorage. */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      {children}
    </NextThemesProvider>
  );
}
