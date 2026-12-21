"use client";

import { useState } from "react";
import type { ScreenTitle } from "@/lib/screen/types";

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
      className={`relative flex aspect-[2/3] items-center justify-center overflow-hidden bg-(--surface-2) ${dimensions[size]}`}
    >
      {item.poster && item.poster !== failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          alt=""
          src={item.poster}
          loading={size === "match" ? "eager" : "lazy"}
          referrerPolicy="no-referrer"
          className="absolute inset-0 size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          onError={() => setFailed(item.poster!)}
        />
      ) : (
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
