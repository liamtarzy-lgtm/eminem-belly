"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { PlaylistSong } from "@/lib/apple/types";
import { pendingHandoff, dismissHandoff } from "@/lib/apple/return";

export type MusicSource = { name: string; songs: PlaylistSong[]; saved?: boolean };

// Load MusicKit only on demand, including the return from an explicit tap.
const AppleMusicDialog = dynamic(() => import("./AppleMusicDialog"), { ssr: false });

export function AppleMusicButton({ accountId, source, onOpen, disabled }: {
  accountId: string;
  source?: MusicSource;
  onOpen?: () => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  useEffect(() => {
    if (!pendingHandoff(accountId, true)) return;
    const frame = requestAnimationFrame(() => source ? setOpen(true) : router.replace("/apple-music"));
    return () => cancelAnimationFrame(frame);
  }, [accountId, source, router]);

  return (
    <div className={source ? "-my-2 text-center" : "shrink-0"}>
      <button
        type="button"
        aria-haspopup={source ? "dialog" : undefined}
        aria-label={source ? "Create Apple Music playlist" : "Rank from Apple Music"}
        disabled={disabled}
        onClick={() => { onOpen?.(); if (source) setOpen(true); else router.push("/apple-music"); }}
        className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-1 text-[13px] font-medium text-neutral-300 transition-colors hover:text-foreground focus-visible:outline-(--accent-soft) disabled:opacity-60 sm:text-sm"
      >
        <svg viewBox="0 0 20 20" className="size-4 text-(--accent-soft)" fill="currentColor" aria-hidden="true">
          <path d="M16.7 1.8a.8.8 0 0 0-.7-.16L6.1 3.85a.8.8 0 0 0-.62.78v8.07a4 4 0 0 0-1.78.09c-1.86.5-3 1.95-2.58 3.36.4 1.4 2.19 2.06 4.04 1.54 1.4-.4 2.33-1.5 2.33-2.82V7.6l7.57-1.7v4.66a4 4 0 0 0-1.8.1c-1.84.5-3 1.94-2.58 3.35.4 1.4 2.2 2.06 4.04 1.54 1.4-.4 2.34-1.5 2.34-2.82V2.45a.8.8 0 0 0-.36-.65Z" />
        </svg>
        {source ? "Create Apple Music playlist" : "Apple Music"}
      </button>
      {open && source && <AppleMusicDialog accountId={accountId} source={source} onClose={() => {
        dismissHandoff(accountId);
        setOpen(false);
      }} />}
    </div>
  );
}
