import { Suspense } from "react";
import { Analytics } from "./_components/Analytics";
import { analyticsEnabled } from "@/lib/analytics/events";
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { HeaderUser } from "./_components/HeaderUser";
import { HeaderNav } from "./_components/HeaderNav";
import { NowPlaying } from "./_components/NowPlaying";
import { ListSwitcher } from "./_components/ListSwitcher";
import { hasIncomingRequests } from "@/lib/friends/requests";
import { getUnreadMatchups } from "@/lib/matchups/data";
import { getViewer } from "@/lib/session";
import { SITE_NAME, SITE_OG_IMAGE, SITE_URL } from "@/lib/site";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const title = `${SITE_NAME} | Rank Songs, Movies, TV Shows & Books`;
const description =
  "Rank your favorite songs, movies, TV shows and books two at a time. Make a tier list, share your top 10 and compare picks with friends. Start free without an account.";
const bingVerification = process.env.BING_SITE_VERIFICATION?.trim();

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: title, template: `%s | ${SITE_NAME}` },
  description,
  applicationName: SITE_NAME,
  referrer: "strict-origin",
  verification: {
    google: process.env.GOOGLE_SITE_VERIFICATION?.trim() || undefined,
    other: bingVerification ? { "msvalidate.01": bingVerification } : undefined,
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    // Next.js resolves "./" against the current page path.
    url: "./",
    images: [SITE_OG_IMAGE],
  },
  twitter: { card: "summary_large_image" },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
};

async function MainNavigation() {
  const viewer = await getViewer();
  if (!viewer || viewer.isGuest) return <HeaderNav incoming={false} />;
  const [incoming, replies] = await Promise.all([
    hasIncomingRequests(viewer.userId),
    getUnreadMatchups(viewer.userId).catch(() => null),
  ]);
  return <HeaderNav incoming={incoming} accountId={viewer.userId} replies={replies} />;
}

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
      <body className="min-h-full flex flex-col">
        {analyticsEnabled() && (
          <>
            <Suspense fallback={null}><Analytics /></Suspense>
            <iframe hidden title="Analytics" src="/api/analytics/frame" referrerPolicy="no-referrer" />
          </>
        )}
        <header className="sticky top-0 z-20 border-b border-(--border) bg-(--background)/95 backdrop-blur">
          <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4">
            <Link
              href="/"
              className="font-bold tracking-tight text-base sm:text-lg shrink-0"
            >
              Song<span className="text-(--accent-soft)">Ranker</span>
            </Link>
            <MainNavigation />
            <HeaderUser />
          </div>
          <ListSwitcher />
        </header>
        <main className="flex flex-1 flex-col">{children}</main>
        <NowPlaying />
      </body>
    </html>
  );
}
