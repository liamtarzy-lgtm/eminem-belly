"use client";

import { useId, useState, type ReactNode } from "react";

export function ExampleSwitcher({ children }: { children: [ReactNode, ReactNode] }) {
  const [selected, setSelected] = useState(0);
  const display = useId();
  return (
    <section aria-label="Example taste cards">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs font-bold tracking-widest text-[#ffe681] uppercase">Pick the movie</span>
        <div role="group" aria-label="Choose a movie for the example"
          className="grid w-full grid-cols-2 rounded-full border border-(--border) bg-(--surface) p-1 sm:w-auto">
          {["Fight Club", "Pulp Fiction"].map((movie, i) => (
            <button key={movie} type="button" aria-pressed={i === selected} aria-controls={display}
              onClick={() => setSelected(i)}
              className="min-h-10 cursor-pointer rounded-full px-3 text-sm font-semibold text-neutral-300 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ffe681] aria-pressed:bg-[#ffe681] aria-pressed:text-[#281535] sm:px-6">
              {movie}
            </button>
          ))}
        </div>
      </div>
      <div id={display} aria-live="polite" aria-atomic="true">
        {children[selected]}
      </div>
    </section>
  );
}
