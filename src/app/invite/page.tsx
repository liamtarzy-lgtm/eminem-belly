import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Invite unavailable",
  robots: { index: false, follow: false },
};

export default function UnavailableInvite() {
  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-3 px-6 py-12 text-center">
      <h1 className="text-2xl font-bold tracking-tight">This invite is unavailable</h1>
      <p className="text-(--muted)">Ask your friend for a fresh link to their ranking.</p>
      <Link href="/" className="mt-3 font-medium text-(--accent-soft)">
        Rank songs →
      </Link>
    </div>
  );
}
