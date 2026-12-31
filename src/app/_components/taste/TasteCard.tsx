"use client";

import { useEffect, useId, useRef, useState } from "react";
import { track } from "@/lib/analytics";
import type { Kind } from "@/lib/analytics/events";
import type { MusicCard } from "@/lib/ranking/music-card";
import { getMusicCard } from "@/lib/ranking/music-card-action";
import { getScreenTaste } from "@/lib/screen/taste-action";
import { SITE_URL } from "@/lib/site";
import { SocialIcon } from "../SocialIcon";
import { category, drawCard, palettes, prepare, type OverallCardData } from "./art";

function analysis(data: Prepared["data"]) {
  return data.assisted ? "assisted" : data.matched ? "local_model" : "catalog";
}

type Prepared = Awaited<ReturnType<typeof prepare>>;
type Preview = { file: File; url: string; canShare: boolean; canCopy: boolean; color: number };

function makePreview(file: File, color: number): Preview {
  const canCopy = !!navigator.clipboard?.write && typeof ClipboardItem !== "undefined";
  let canShare = false;
  try { canShare = !!navigator.share && !!navigator.canShare?.({ files: [file] }); } catch {}
  return { file, url: URL.createObjectURL(file), color, canShare, canCopy };
}

const nouns = { books: "books", movies: "movies", shows: "TV shows", songs: "songs" };

type ListCard = { kind: Kind; count: number };
type ProfileCard = { data: OverallCardData; privatePicks: boolean };

export function TasteCard(props: ListCard) {
  return <CardDialog {...props} />;
}

export function OverallCardButton({ data, privatePicks }: ProfileCard) {
  // A changed ranking or privacy setting must discard the old preview.
  return <CardDialog key={JSON.stringify([data, privatePicks])} kind="overall" data={data} privatePicks={privatePicks} />;
}

type CardRequest = ListCard | ({ kind: "overall" } & ProfileCard);
type ArtistRequest = { kind: "songs"; fan: MusicCard | null };

// Shared by standalone cards and the export view inside the fan details.
// Preparing the PNG is always an explicit action, never an effect of rendering.
export function useCardPreview(props: CardRequest | ArtistRequest) {
  const { kind } = props;
  const overall = kind === "overall";
  const count = overall ? props.data.total : "fan" in props ? props.fan?.total ?? 0 : props.count;
  const warn = overall && props.privatePicks;
  const warningId = useId();
  const revision = useRef(0);
  const [pending, setPending] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState("");
  const [prepared, setPrepared] = useState<Prepared>();
  const [preview, setPreview] = useState<Preview>();
  const options = palettes(kind);
  const name = kind === "shows" ? "TV" : category[kind].toLowerCase();
  const fields = overall ? { source: "profile" } as const : { kind, source: "taste_card" } as const;

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);

  useEffect(() => () => { revision.current++; }, []);

  async function create(color: number, existing?: Prepared) {
    const request = ++revision.current;
    setPending(true);
    setMessage("");
    setFailed(false);
    if (!existing) track("taste_card_requested", fields);
    try {
      let ready = existing;
      if (!ready) {
        const data = overall ? props.data : "fan" in props ? props.fan
          : kind === "songs" ? await getMusicCard() : await getScreenTaste(kind);
        if (!data) throw new Error("No eligible list");
        ready = await prepare(data);
      }
      const file = await drawCard(kind, ready, color);
      if (request !== revision.current) return;
      setPrepared(ready);
      setPreview(makePreview(file, color));
      if (!existing) track("taste_card_viewed", { ...fields, analysis: analysis(ready.data) });
    } catch {
      if (request !== revision.current) return;
      track("taste_card_failed", fields);
      if (existing) setMessage("Couldn’t change the color. Your original card is ready.");
      else setFailed(true);
    } finally {
      if (request === revision.current) setPending(false);
    }
  }

  function start() {
    setMessage("");
    if (preview && prepared && (!("fan" in props) || prepared.data === props.fan)) {
      track("taste_card_viewed", { ...fields, analysis: analysis(prepared.data) });
    } else {
      setPrepared(undefined);
      setPreview(undefined);
      void create(0);
    }
  }

  function stop() {
    revision.current++;
    setPending(false);
  }

  async function send(method: "share" | "copy") {
    if (!preview || sharing || pending) return;
    setSharing(true);
    setMessage("");
    track("share_opened", { ...fields, method });
    try {
      if (method === "copy") {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": preview.file })]);
        setMessage("Card copied. Paste it into a message.");
      } else {
        // Share a flattened image and a generic invitation. Never include
        // profile details, private list URLs or the sign-in link.
        const url = SITE_URL + (overall ? "/taste-cards" : kind === "songs" ? "/" : "/" + kind) + "?via=card";
        await navigator.share({ files: [preview.file], text: "What’s your type? " + url });
      }
      track("share_completed", { ...fields, method });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      track("share_failed", { ...fields, method });
      setMessage("Try saving the image and sending it from your photos.");
    } finally {
      setSharing(false);
    }
  }

  const { paper, ink } = options[0];
  const data = prepared?.data;
  const disabled = pending || sharing;
  const button = "inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-2 text-sm font-bold disabled:opacity-50";
  const content =
    data && preview ? (
      <>
        {/* The preview and native share use the very same PNG. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={preview.url} alt={data.type + ". " + data.description + " Featured picks include " + data.picks.map(p => overall && p.credit ? p.title + " (" + p.credit + ")" : p.title).join(", ") + "."}
          width={1080} height={1350} className="mx-auto w-full max-w-[min(100%,47dvh)] rounded-xl" />
        <div role="group" aria-label="Card color" className="my-3 flex justify-center gap-1.5">
          {options.map((option, i) => (
            <button type="button" key={option.name} aria-pressed={preview.color === i}
              disabled={disabled} onClick={() => void create(i, prepared)}
              className="flex min-h-10 items-center gap-1.5 rounded-full border border-transparent px-2 text-xs font-semibold text-neutral-300 aria-pressed:border-white/60 aria-pressed:text-white sm:px-3">
              <span className="size-4 rounded-full border border-white/30" style={{ background: "linear-gradient(130deg," + option.paper + " 50%," + option.flare + " 50%)" }} />
              {option.name}
            </button>
          ))}
        </div>
        {warn && <p id={warningId} className="mb-3 rounded-xl bg-amber-300/10 px-3 py-2 text-sm text-amber-100">
          This image may include private or unlisted picks. Anyone you send it to can see everything on the card.
        </p>}
        <div className="flex gap-2">
          {(preview.canShare || preview.canCopy) && <button type="button" disabled={disabled} className={button + " bg-white text-black"}
            aria-describedby={warn ? warningId : undefined}
            onClick={() => void send(preview.canShare ? "share" : "copy")}>
            <SocialIcon name={preview.canShare ? "share" : "copy"} />
            {preview.canShare ? "Share card" : "Copy image"}
          </button>}
          <a className={button + " border border-white/25 bg-(--surface-2)"} href={preview.url} download={preview.file.name}
            aria-describedby={warn ? warningId : undefined}
            onClick={() => track("taste_card_saved", fields)}>
            Save image
          </a>
        </div>
        <p role="status" className="mt-3 text-center text-xs text-neutral-400">
          {message || ((data.assisted ? "AI helped tag favorites. " : "") + "Only the card is shared. Your list settings stay the same.")}
        </p>
        {!overall && kind !== "songs" && (
          <details className="mt-2 text-center text-xs leading-relaxed text-neutral-400">
            <summary className="cursor-pointer text-neutral-300">How this was made</summary>
            <p className="mt-1">
              Your top five shape your type. Tied picks count equally.
              {data.assisted && " AI tagged public catalog entries."}
              {data.matched && " SongRanker’s local model matched your favorites with similar works in a labeled collection."}
              {!data.assisted && !data.matched && " SongRanker used patterns in your catalog details."}
              {data.note && " " + data.note}
            </p>
          </details>
        )}
      </>
    ) : failed ? (
      <div className="space-y-4 py-12 text-center">
        <p role="alert">Couldn’t make this card.{!overall && !("fan" in props) && " Check that you’re signed in and have five picks."}</p>
        <button type="button" className={button + " bg-white px-5 text-black"} onClick={() => void create(0)}>Try again</button>
      </div>
    ) : (
      <div role="status" className="grid aspect-[4/5] place-items-center rounded-2xl text-center font-bold" style={{ background: paper, color: ink }}>
        <div>
          <span className="mb-4 block text-6xl motion-safe:animate-pulse" aria-hidden="true">✦</span>
          {overall || "fan" in props ? "Preparing your card…" : `Finding your type across ${count} ${nouns[kind]}…`}
        </div>
      </div>
    );
  return { start, stop, content, name, data, theme: options[0] };
}

function CardDialog(props: CardRequest) {
  const { kind } = props;
  const overall = kind === "overall";
  const count = overall ? props.data.total : props.count;
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const { start, stop, content, name, data, theme: { paper, ink, sticker } } = useCardPreview(props);

  function open() {
    dialog.current?.showModal();
    start();
  }

  if (!overall && !count) return null;
  if (!overall && count < 5) {
    return <p className="my-3 text-center text-xs text-neutral-400">
      Rank {5 - count} more to unlock your {name} card.
    </p>;
  }

  return (
    <div className={overall ? "inline-flex shrink-0 text-left" : "my-4 text-left"}>
      {overall ? (
        <button type="button" aria-haspopup="dialog" onClick={open}
          className="inline-flex min-h-10 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#281535] px-3.5 text-sm font-bold whitespace-nowrap text-[#fff1b8] transition hover:bg-[#452558]">
          <SocialIcon name="share" size={16} />Share card
        </button>
      ) : <button type="button" aria-haspopup="dialog" onClick={open}
        className="flex w-full cursor-pointer items-center gap-3 overflow-hidden rounded-2xl px-3.5 py-3 text-left transition hover:brightness-110"
        style={{ color: ink, backgroundColor: paper }}>
        <svg aria-hidden="true" width="52" height="52" viewBox="0 0 52 52" className="shrink-0">
          <rect x="5" y="9" width="30" height="36" rx="4" transform="rotate(-14 20 27)" fill={sticker} stroke={ink} strokeWidth="2" />
          <g transform="rotate(10 31 25)">
            <rect x="15" y="4" width="31" height="40" rx="4" fill={ink} />
            <path fill={paper} d="m31 8 3 10 9 3-9 3-3 10-3-10-9-3 9-3Z" />
            <rect x="21" y="36" width="19" height="2" fill={paper} />
          </g>
        </svg>
        <span className="flex-1">
          <span className="block text-[11px] font-bold tracking-widest uppercase">Your {name} type</span>
          <span className="block text-base leading-tight font-extrabold tracking-tight sm:text-lg">
            {data?.type ?? "Make my taste card"}
          </span>
        </span>
        <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full" style={{ backgroundColor: ink, color: paper }}>
          <SocialIcon name="arrow" size={19} />
        </span>
      </button>}
      {!overall && kind !== "songs" && <p className="mt-1.5 text-center text-xs text-neutral-400">
        AI may tag catalog titles from your favorites. Your name and ranking order stay out of the request.
      </p>}
      <dialog ref={dialog} data-song-dialog aria-labelledby={heading}
        className="fixed inset-0 m-auto max-h-[96dvh] w-[min(94vw,460px)] max-w-none overflow-y-auto rounded-3xl border border-(--border) bg-(--surface) p-4 text-white shadow-2xl backdrop:bg-black/80"
        onClick={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}
        onClose={stop}>
        <div>
          <header className="mb-3 flex items-center justify-between">
            <h2 id={heading} className="text-lg font-bold tracking-tight">{overall ? "Overall taste card" : `Your ${name} card`}</h2>
            <button type="button" aria-label="Close card" className="grid size-9 place-items-center rounded-full bg-(--surface-2)" onClick={() => dialog.current?.close()}>
              <SocialIcon name="close" />
            </button>
          </header>
          {content}
        </div>
      </dialog>
    </div>
  );
}
