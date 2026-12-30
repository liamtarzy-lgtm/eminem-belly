"use client";

import Image from "next/image";
import { useId, useRef, useState, type CSSProperties } from "react";
import { deepenFanType } from "@/lib/ranking/fan-action";
import { track } from "@/lib/analytics";
import { Impression } from "./Impression";
import type { FanType } from "@/lib/ranking/fan-type";
import { SocialIcon } from "./SocialIcon";
import styles from "./FanTypeDetails.module.css";

const palettes = {
  coral: ["#ff816e", "#b52136"],
  gold: ["#ffce72", "#c65b29"],
  violet: ["#c2a4ff", "#7543c6"],
  blue: ["#8edafa", "#3161af"],
};

function Record({ art }: { art: string | null }) {
  return (
    <span className={styles.disc} aria-hidden>
      <span className={styles.label}>
        {art && <Image alt="" src={art} width={112} height={112} unoptimized />}
      </span>
    </span>
  );
}

export function FanTypeDetails({ artist, total, result: initial, requestId }: {
  artist: string; total: number; result: FanType; requestId?: number;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [updated, setUpdated] = useState<FanType | null>();
  const [pending, setPending] = useState(false);
  const [issue, setIssue] = useState("");
  const result = updated ?? initial;
  function openDetails() {
    dialog.current?.showModal();
    track("fan_type_opened", { kind: "songs", source: "list" });
    if (!requestId || pending || updated) return;
    setPending(true);
    setIssue("");
    deepenFanType(requestId).then(response => {
      if (response && "unavailable" in response) setIssue(response.unavailable);
      else setUpdated(response);
    }, () => setIssue("connection")).finally(() => setPending(false));
  }
  const heading = useId();
  const [ink, shade] = palettes[result.accent];
  const colors = { "--ink": ink, "--shade": shade } as CSSProperties;
  const art = result.examples[0]?.art ?? null;
  const name = artist.replace(/^The /i, "");
  return (
    <div className="mt-3 w-full" style={colors}>
      <Impression name="fan_type_revealed" kind="songs" source="list" />
      <button type="button" aria-haspopup="dialog" onClick={openDetails} className={styles.trigger}>
        <span className={styles.icon}><Record art={art} /></span>
        <span className="min-w-0 flex-1 text-left">
          <span className={styles.eyebrow}>Your fan type</span>
          <span className="mt-0.5 block text-base font-semibold leading-tight tracking-tight text-white sm:text-lg">{result.type}</span>
        </span>
        <span className={styles.more}>More <SocialIcon name="arrow" size={14} /></span>
      </button>
      <dialog ref={dialog} data-song-dialog aria-labelledby={heading} className={styles.dialog}
        onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
        <div className="text-left">
          <div className={styles.hero}>
            <Record art={art} />
            <p className={styles.eyebrow}>Your {name} fan type</p>
            <h2 id={heading} aria-live="polite">{result.type}</h2>
            <button type="button" aria-label="Close fan type" className={styles.close} onClick={() => dialog.current?.close()}>
              <SocialIcon name="close" size={16} />
            </button>
          </div>
          <div className="p-5 sm:p-6">
            <p className="text-[15px] leading-relaxed text-neutral-200">{result.description}</p>
            <ul className="my-5 space-y-3" aria-label="Songs behind your fan type">
              {result.examples.map(({ display, rank, label, art }, i) => (
                <li key={i} className="flex items-center gap-3">
                  <span className={styles.art} aria-hidden>
                    {art ? <Image alt="" src={art} width={84} height={84} unoptimized /> : <Record art={null} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-white">{display}</div>
                    {label && <div className="mt-0.5 text-xs leading-snug text-neutral-400">{label}</div>}
                  </div>
                  <span className="text-sm font-semibold tabular-nums text-[var(--ink)]">#{rank}</span>
                </li>
              ))}
            </ul>
            {result.note && (
              <div className={styles.note}>
                <h3 className={styles.eyebrow}>{result.note.heading}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-neutral-200">{result.note.text}</p>
              </div>
            )}
            <p className="mt-4 text-xs leading-relaxed text-neutral-400" role="status">
              {pending ? "Looking for musical patterns across this artist’s songs…" :
                <>Based on {total} ranked songs, weighted toward your favorites.{result.assisted && " AI helped tag the songs."}</>}
            </p>
            {(issue || result.assisted) && (
              <details className="mt-2 text-xs leading-relaxed text-neutral-400">
                <summary className="cursor-pointer text-neutral-300">How this works</summary>
                <p className="mt-1">SongRanker compares the songs near the top of your list with the rest.
                  AI can tag public songs by sound and style. Your rankings stay in SongRanker.</p>
                {issue && <p className="mt-1">Extra song tags are unavailable for now.</p>}
              </details>
            )}
          </div>
        </div>
      </dialog>
    </div>
  );
}
