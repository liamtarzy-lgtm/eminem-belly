"use client";

import { useState } from "react";
import type { ScreenTitle } from "@/lib/screen/types";

export function Poster({
  item,
  size = "tile",
}: {
  item: ScreenTitle;
  size?: "tile" | "row" | "match";
}) {
  const [failed, setFailed] = useState("");
  const dimensions = {
    tile: "w-full rounded-xl",
    row: "w-11 shrink-0 rounded-md",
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
    </span>
  );
}
