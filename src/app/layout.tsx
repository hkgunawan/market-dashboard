import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://markets.hendragunawan.com"),
  title: {
    default: "Markets · gold, crypto and stocks, with an AI brief that code has to approve",
    template: "%s · Markets",
  },
  description:
    "Charts and trend signals for gold, crypto and stocks, insider buys and fund filings from the SEC, and a daily AI-written brief that plain code checks before it goes live.",
  // Shared links: each page has its own title and text in it, and all have the same picture
  // (opengraph-image.tsx).
  openGraph: { type: "website", siteName: "Markets" },
  twitter: { card: "summary_large_image" },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      {/* Not a flex column: there, a page with auto margins takes the width of its widest
          table, and on a phone the whole page is cut off. */}
      <body className="min-h-full bg-[#010409] text-[#e6edf3]">
        {children}
        <Analytics />
      </body>
    </html>
  );
}
