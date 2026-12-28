"use client";

import { useState } from "react";
import type { ScreenTitle } from "@/lib/screen/types";

// ISBN covers can be unavailable. Keep the book identifiable while the
// image loads and when the catalog has no art for a particular edition.
const bindings = ["#28464b", "#483453", "#723837", "#344563", "#5e492c", "#314936"];

function BookCover({ item }: { item: ScreenTitle }) {
  const index = Array.from(item.title).reduce((n, char) => n + char.charCodeAt(0), 0);
  return (
    <span
      aria-hidden
      style={{ backgroundColor: bindings[index % bindings.length] }}
      className="absolute inset-0 flex items-center justify-center bg-linear-to-r from-black/30 via-transparent to-white/5 font-serif text-amber-100"
    >
      <span className="absolute inset-[8%] left-[13%] border border-amber-200/40" />
      <span className="absolute inset-y-0 left-[6%] w-px bg-black/30 shadow-[1px_0_0_#ffffff20]" />
      <span className="ml-[5%] border-y border-amber-200/60 px-[8%] py-[6%] text-[36cqw] italic">
        {Array.from(item.title)[0]}
      </span>
    </span>
  );
}

export function Poster({
  item,
  size = "tile",
}: {
  item: ScreenTitle;
  size?: "tile" | "row" | "match" | "option";
}) {
  const [failed, setFailed] = useState("");
  const dimensions = {
    tile: "w-full rounded-xl",
    row: "w-11 shrink-0 rounded-md",
    option: "w-7 shrink-0 rounded",
    match: "w-full max-w-[min(13rem,30vh)] rounded-lg",
  };
  return (
    <span
      className={`@container relative flex aspect-[2/3] items-center justify-center overflow-hidden bg-(--surface-2) ${dimensions[size]}`}
    >
      {item.author && <BookCover item={item} />}
      {item.poster && item.poster !== failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          // The browser can give up on a server-rendered image before React
          // attaches onError.
          ref={(image) => {
            if (image?.complete && !image.naturalWidth) setFailed(item.poster!);
          }}
          alt=""
          src={item.poster}
          loading={size === "match" ? "eager" : "lazy"}
          referrerPolicy="no-referrer"
          className="absolute inset-0 size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          onError={() => setFailed(item.poster!)}
        />
      ) : item.author ? null : (
        <span
          aria-hidden
          className="grid size-full place-items-center bg-linear-to-br from-zinc-700 to-stone-950 text-2xl font-bold text-white/70"
        >
          {item.title[0]}
        </span>
      )}
      {size !== "option" && item.id.includes(":s") && (
        <span
          aria-hidden
          className={`absolute rounded bg-black/85 font-bold text-white ${size === "row" ? "bottom-1 left-1 px-1 text-[10px]" : "top-2 left-2 px-2 py-0.5 text-sm"}`}
        >
          S{item.id.split(":s")[1]}
        </span>
      )}
    </span>
  );
}

export function SeasonCredit({ items }: { items: ScreenTitle[] }) {
  if (!items.some((item) => item.poster?.startsWith("https://static.tvmaze.com/"))) return null;
  return (
    <a
      href="https://www.tvmaze.com/"
      target="_blank"
      rel="noreferrer"
      className="mx-auto mt-2 block w-fit rounded text-[11px] text-neutral-400 hover:underline"
    >
      Season art via TVmaze
    </a>
  );
}
