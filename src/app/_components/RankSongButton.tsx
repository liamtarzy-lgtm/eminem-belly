"use client";

import { useRouter } from "next/navigation";
import { rankButtonClass } from "./ViewerRank";
import { useSongPicker } from "./useSongPicker";

export function RankSongButton({ accountId, songId, title, primaryArtist }: {
  accountId: string | null;
  songId: number;
  title: string;
  primaryArtist: string;
}) {
  const router = useRouter();
  const picker = useSongPicker(accountId, () => router.refresh());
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
