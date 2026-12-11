import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Manrope, IBM_Plex_Mono } from "next/font/google";
import "./globals.css";

const ui = Manrope({ subsets: ["latin"], variable: "--font-ui", weight: ["400", "500", "600", "700", "800"], display: "swap" });
const code = IBM_Plex_Mono({ subsets: ["latin"], variable: "--font-code", weight: ["400", "500", "600"], display: "swap" });

export const metadata: Metadata = {
  title: "Rewind Music Player",
  description: "Ad-free desktop music player powered by native Rust streaming, smart auto-queue, synced lyrics, and offline downloads.",
  referrer: "strict-origin-when-cross-origin",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${ui.variable} ${code.variable}`}>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `document.addEventListener('contextmenu', function(e) { e.preventDefault(); });`,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
