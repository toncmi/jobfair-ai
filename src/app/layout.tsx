import type { Metadata, Viewport } from "next";
import { Bai_Jamjuree, IBM_Plex_Sans_Thai_Looped } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

const display = Bai_Jamjuree({
  subsets: ["thai", "latin"],
  weight: ["600", "700"],
  variable: "--font-bai",
  display: "swap",
});

const text = IBM_Plex_Sans_Thai_Looped({
  subsets: ["thai", "latin"],
  weight: ["400", "500", "600"],
  variable: "--font-plex",
  display: "swap",
});

export const metadata: Metadata = {
  title: "อาชีพแห่งอนาคต",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  userScalable: false,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="th" className={`${display.variable} ${text.variable}`}>
      <body>{children}</body>
    </html>
  );
}
