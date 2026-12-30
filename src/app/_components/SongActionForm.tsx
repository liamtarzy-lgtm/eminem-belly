"use client";

import { startTransition, type ReactNode } from "react";
import { track, trackPlacement } from "@/lib/analytics";

type Props = {
  action: (data: FormData) => Promise<{ ok: boolean; count?: number; abandoned?: boolean }>;
  event: "ranking_choice" | "ranking_skip" | "ranking_undo";
  listKey: string;
  tie?: boolean;
  className?: string;
  children: ReactNode;
};

// Keep the native server action available before hydration. In the browser,
// wait for its acknowledgement so a failed submit never counts as a pick.
export function SongActionForm({ action, event, listKey, tie, className, children }: Props) {
  const nativeAction: (data: FormData) => void = action;
  return (
    <form action={nativeAction} className={className} onSubmit={(submit) => {
      submit.preventDefault();
      const data = new FormData(submit.currentTarget);
      startTransition(async () => {
        try {
          const result = await action(data);
          if (!result.ok) return;
          track(event, { kind: "songs", source: "rank", reason: tie ? "tie" : undefined });
          if (result.abandoned) track("ranking_abandoned", { kind: "songs", source: "rank", reason: "cancel" });
          if (result.count) trackPlacement("songs", result.count, listKey, "rank");
        } catch (error) {
          track("ranking_error", { kind: "songs", source: "rank", reason: "save" });
          throw error;
        }
      });
    }}>
      {children}
    </form>
  );
}
