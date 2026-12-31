"use client";

import { useRouter } from "next/navigation";
import { useSongPicker } from "@/app/_components/useSongPicker";
import { openMusicPath } from "@/lib/friends/links";
import type { MatchupArtist } from "@/lib/matchups/song-followup";

export function RankMatchupSongs({ accountId, artists }: {
  accountId: string;
  artists: MatchupArtist[];
}) {
  const router = useRouter();
  const picker = useSongPicker(accountId, result => {
    // A first placement has no opponents. Continue with this artist's
    // catalog. Otherwise stay here so the second song can be ranked too.
    if (result.count === 1) window.location.assign(openMusicPath(result.listKey, "browse"));
    else router.refresh();
  }, "shared");

  return (
    <section aria-label="Your song rankings" className="mt-5 grid gap-3">
      {artists.map(({ name, listKey, started, unranked }) => (
        <div key={listKey ?? name} className="rounded-2xl border border-(--border) bg-(--surface) p-4 text-sm wrap-anywhere">
          {listKey && (
            <a href={openMusicPath(listKey, started ? "list" : "browse")} className="font-semibold text-(--accent-soft) hover:underline">
              {started ? `View your ${name} list` : `Browse more songs by ${name}`} →
            </a>
          )}
          {unranked.length ? (
            <div className={`flex flex-wrap justify-center gap-2 ${listKey ? "mt-3" : ""}`}>
              {unranked.map(song => (
                <button
                  key={song.songId}
                  type="button"
                  disabled={picker.pending}
                  onClick={() => picker.pickArtist({ ...song, deezerId: null })}
                  className="min-h-11 max-w-full cursor-pointer rounded-xl bg-(--accent) px-4 py-2 font-semibold text-white hover:bg-(--accent)/85 disabled:opacity-60"
                >
                  {started ? "Rank" : "Start your list with"} {song.title}
                  {!listKey && <span className="block text-sm font-normal">Then browse more songs by {name} →</span>}
                </button>
              ))}
            </div>
          ) : (
            <p className="mt-1 text-neutral-400">Already ranked</p>
          )}
        </div>
      ))}
      {picker.dialog}
      {picker.notice}
    </section>
  );
}
