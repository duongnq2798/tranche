import "./globals.css";

import type { Metadata, Viewport } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { Nav } from "@/components/Nav";
import { WalletProvider } from "@/lib/client/wallet";
import { publicConfig } from "@/server/public-config";

const SITE = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: "Tranche · Back the work, not the promise", template: "%s · Tranche" },
  openGraph: { siteName: "Tranche", type: "website" },
  twitter: { card: "summary_large_image" },
  description:
    "Crowdfunding on Cardano where your pledge is paid out one milestone at a time, after an independent review. If a milestone fails, you take back what was not paid.",
};

export const viewport: Viewport = { themeColor: "#281E15", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  const config = publicConfig();
  return (
    <html lang="en">
      <head>
        <link rel="preload" href="/fonts/newsreader-latin.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/fonts/bvp-latin-400.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
      </head>
      <body>
        <WalletProvider config={config}>
          <a href="#main" className="sr-only">
            Skip to content
          </a>
          <Nav />
          <div id="main">{children}</div>
          <footer className="wrap site-foot">
            <span>
              Tranche · on Cardano {config.network} · no trackers, no cookies
            </span>
            <nav aria-label="Footer">
              <Link href="/help">Help</Link>
              <Link href="/reviewers">Reviewers</Link>
              <Link href="/protection">How your money is protected</Link>
              <a href={config.repo} target="_blank" rel="noopener noreferrer">
                Source code
              </a>
            </nav>
          </footer>
        </WalletProvider>
      </body>
    </html>
  );
}
