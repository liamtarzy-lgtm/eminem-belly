"use client";

import { useState, useTransition } from "react";
import { markMatchupsRead } from "@/lib/matchups/actions";
import { SocialIcon } from "../_components/SocialIcon";

export function MarkMatchupsRead({ accountId, ids }: { accountId: string; ids: number[] }) {
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);

  function markRead() {
    setFailed(false);
    startTransition(async () => {
      const ok = await markMatchupsRead(accountId, ids).catch(() => false);
      if (!ok) setFailed(true);
    });
  }

  return (
    <div className="text-sm">
      <button
        type="button"
        disabled={pending}
        onClick={markRead}
        className="inline-flex min-h-10 items-center gap-1.5 font-medium text-(--accent-soft) hover:underline disabled:opacity-60"
      >
        <SocialIcon name="check" size={16} />
        {pending ? "Updating…" : ids.length === 1 ? "Mark as read" : `Mark ${ids.length} as read`}
      </button>
      {failed && <p role="alert">Couldn’t mark answers as read. Refresh and try again.</p>}
    </div>
  );
}
