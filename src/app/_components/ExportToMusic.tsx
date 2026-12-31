"use client";

import { useId, useRef, useState } from "react";
import { SocialIcon } from "./SocialIcon";

type Item = { title: string; artist: string };
type Destination = "Spotify" | "Apple Music" | "Text";

// The transfer service only receives songs the listener explicitly pastes.
export function ExportToMusic({ songs, destination }: { songs: Item[]; destination: Destination }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [message, setMessage] = useState("");
  const [count, setCount] = useState(String(songs.length));
  const total = Number(count);
  const valid = Number.isInteger(total) && total > 0 && total <= songs.length;
  const text = valid ? songs.slice(0, total)
    .map(s => `${s.title} - ${s.artist}`.replace(/[\r\n]+/g, " ")).join("\n") : "";
  const plain = destination === "Text";
  const target = destination === "Spotify" ? "spotify" : "apple-music";

  return (
    <>
      <button type="button" aria-haspopup="dialog"
        onClick={() => { setMessage(""); setCount(String(songs.length)); dialog.current?.showModal(); }}
        className="inline-flex min-h-11 items-center justify-center gap-1.5 px-1 text-[13px] font-medium text-neutral-300 hover:text-foreground sm:text-sm">
        {plain && <SocialIcon name="copy" size={14} />}
        {plain ? "Copy list" : `Export to ${destination}`}
      </button>
      <dialog ref={dialog} data-song-dialog aria-labelledby={heading}
        className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md space-y-4 overflow-auto rounded-2xl border border-(--border) bg-(--surface) p-5 text-left text-sm text-foreground backdrop:bg-black/75">
        <div className="flex items-center justify-between gap-3">
          <h2 id={heading} className="text-xl font-bold">{plain ? "Copy song list" : `Export to ${destination}`}</h2>
          <button aria-label="Close" className="rounded-full bg-(--surface-2) p-2" onClick={() => dialog.current?.close()}>
            <SocialIcon name="close" />
          </button>
        </div>
        {!plain && <p className="leading-relaxed text-neutral-300">
          Copy the list, then paste it into Tune My Music. Review the matches there and sign in to {destination} to create your playlist.
        </p>}
        <label className="flex items-center gap-2">
          First
          <input type="number" min={1} max={songs.length} inputMode="numeric" value={count}
            onChange={e => { setCount(e.target.value); setMessage(""); }}
            className="h-10 w-24 rounded-lg border border-(--border) bg-background px-3 text-base" />
          of {songs.length} {songs.length === 1 ? "song" : "songs"}
        </label>
        <textarea readOnly aria-label="Songs in list order" value={text}
          className="h-36 w-full resize-none rounded-lg border border-(--border) bg-background p-3 text-sm leading-relaxed"
          onFocus={e => e.currentTarget.select()} />
        <button type="button" disabled={!valid} onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setMessage("List copied.");
          } catch {
            setMessage("Select the text above and copy it manually.");
          }
        }} className="min-h-11 w-full rounded-lg bg-foreground font-semibold text-background disabled:opacity-50">
          Copy songs
        </button>
        {message && <p role="status" className="text-center text-neutral-300">{message}</p>}
        {!plain && (
          <a className="block text-center font-semibold text-(--accent-soft) hover:underline" target="_blank" rel="noreferrer"
            href={`https://www.tunemymusic.com/transfer/freetext-to-${target}`}>Open Tune My Music ↗</a>
        )}
      </dialog>
    </>
  );
}
