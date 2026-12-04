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
    default: "Market Dashboard",
    template: "%s · Market Dashboard",
  },
  description: "Personal watchlist dashboard — gold, crypto, indices and stocks with charts and indicators.",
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
