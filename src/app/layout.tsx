import { GoogleAnalytics } from "@next/third-parties/google";
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { HeaderUser } from "./_components/HeaderUser";
import { HeaderNav } from "./_components/HeaderNav";
import { NowPlaying } from "./_components/NowPlaying";
import { ListSwitcher } from "./_components/ListSwitcher";
import { hasIncomingRequests } from "@/lib/friends/requests";
import { getViewer } from "@/lib/session";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const title = "Song Ranker — Rank Any Artist's Songs, Head to Head";
const description =
  "Pick an artist, choose between two songs at a time, and get your definitive ranking of their whole catalog. Free song ranker with tier lists, shareable top 10s and music games.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: title, template: `%s | ${SITE_NAME}` },
  description,
  applicationName: SITE_NAME,
  referrer: "strict-origin",
  keywords: [
    "song ranker",
    "rank songs",
    "music ranker",
    "song ranking",
    "album ranker",
    "song tier list",
    "rank artist songs",
  ],
  // Fully public: every search engine may index and follow.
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
    title,
    description,
    url: "/",
  },
  twitter: { card: "summary_large_image", title, description },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
};

async function MainNavigation() {
  const viewer = await getViewer();
  const incoming = viewer && !viewer.isGuest ? await hasIncomingRequests(viewer.userId) : false;
  return <HeaderNav incoming={incoming} />;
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
        <header className="sticky top-0 z-20 border-b border-(--border) bg-(--background)/95 backdrop-blur">
          <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4">
            <Link
              href="/"
              className="font-bold tracking-tight text-base sm:text-lg shrink-0"
            >
              Song<span className="text-(--accent)"> · </span>Ranker
            </Link>
            <MainNavigation />
            <HeaderUser />
          </div>
          <ListSwitcher />
        </header>
        <main className="flex flex-1 flex-col">{children}</main>
        <NowPlaying />
      </body>
      {/* GA4 — only loads when NEXT_PUBLIC_GA_ID is set (production). It's
          inlined at build time, so changing it needs a redeploy. */}
      {process.env.NEXT_PUBLIC_GA_ID && (
        <GoogleAnalytics gaId={process.env.NEXT_PUBLIC_GA_ID} />
      )}
    </html>
  );
}
