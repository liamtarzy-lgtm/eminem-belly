"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSongPicker } from "@/app/_components/useSongPicker";
import { openMusicPath } from "@/lib/friends/links";
import type { ListKey } from "@/lib/lists";

const primary = "rounded-xl bg-(--accent) p-3 font-semibold text-white wrap-anywhere hover:bg-(--accent-soft) disabled:opacity-60";
const secondary = "rounded-xl border border-(--border) bg-(--surface) p-3 font-semibold wrap-anywhere hover:border-(--accent-soft) disabled:opacity-60";

export function SongActions({ accountId, song, firstSong, rankedArtistKey, rankedOverall }: {
  accountId: string | null;
  song: { songId: number; title: string; primaryArtist: string; deezerId: null };
  firstSong: boolean;
  rankedArtistKey: ListKey | null;
  rankedOverall: boolean;
}) {
  const router = useRouter();
  // The picker can resolve a new artist that wasn't in the local catalog
  // when the link opened. Use its confirmed list for the next step.
  const [placed, setPlaced] = useState<ListKey | null>(null);
  const picker = useSongPicker(accountId, (result) => {
    if (result.listKey !== "all") setPlaced(result.listKey);
    router.refresh();
  }, "shared");
  const artistKey = placed ?? rankedArtistKey;

  return (
    <div className="mt-6 grid gap-2">
      {artistKey ? (
        <>
          <p className="mb-1 text-sm wrap-anywhere text-neutral-300">
            Already in{" "}
            <a className="font-semibold text-(--accent-soft) hover:underline" href={openMusicPath(artistKey)}>
              your {song.primaryArtist} ranking
            </a>
          </p>
          <a href={openMusicPath(artistKey, "browse")} className={primary}>
            Browse more songs by {song.primaryArtist} →
          </a>
        </>
      ) : (
        <button type="button" disabled={picker.pending} onClick={() => picker.pickArtist(song)} className={primary}>
          {firstSong ? `Start my ${song.primaryArtist} ranking` : `Rank within ${song.primaryArtist}`}
        </button>
      )}
      {rankedOverall ? (
        <a href={openMusicPath("all")} className={secondary}>View in my All songs list →</a>
      ) : (
        <button type="button" disabled={picker.pending} onClick={() => picker.pickOverall(song)} className={secondary}>
          Rank overall
        </button>
      )}
      {picker.dialog}
      {picker.notice}
    </div>
  );
}
