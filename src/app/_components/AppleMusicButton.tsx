"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import type { PlaylistSong } from "@/lib/apple/types";

export type MusicSource = { name: string; songs: PlaylistSong[]; saved?: boolean };

// No MusicKit code or requests until the listener opens this control.
const AppleMusicDialog = dynamic(() => import("./AppleMusicDialog"), { ssr: false });

export function AppleMusicButton({ accountId, source, onOpen, disabled }: {
  accountId: string;
  source?: MusicSource;
  onOpen?: () => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className={source ? "text-center" : "text-center text-sm"}>
      <button
        type="button"
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => { onOpen?.(); setOpen(true); }}
        className={source
          ? "flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-(--border) bg-(--surface) px-4 py-3 text-sm font-semibold hover:border-(--accent-soft)"
          : "min-h-9 cursor-pointer font-medium text-(--accent-soft) hover:underline disabled:opacity-60"}
      >
        <span aria-hidden className="mr-1">♫</span>
        {source ? "Create Apple Music playlist" : "Rank your Apple Music Replay"}
      </button>
      {open && <AppleMusicDialog accountId={accountId} source={source} onClose={() => setOpen(false)} />}
    </div>
  );
}
