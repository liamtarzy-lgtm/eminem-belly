"use client";

import { useRouter } from "next/navigation";
import { rankButtonClass } from "./ViewerRank";
import { useSongPicker } from "./useSongPicker";

export function RankSongButton({ accountId, songId, title, primaryArtist, source = "shared" }: {
  accountId: string | null;
  songId: number;
  title: string;
  primaryArtist: string;
  source?: "shared" | "list";
}) {
  const router = useRouter();
  const picker = useSongPicker(accountId, () => router.refresh(), source);
  return (
    <>
      <button
        type="button"
        className={rankButtonClass}
        aria-label={`Rank ${title}`}
        aria-haspopup="dialog"
        disabled={picker.pending}
        onClick={() => picker.pick({ songId, title, primaryArtist, deezerId: null })}
      >
        Rank it
      </button>
      {picker.dialog}
      {picker.notice}
    </>
  );
}
