"use client";

import { useState, useTransition } from "react";
import { removeFriendAction, revokeInviteAction } from "@/lib/friends/actions";

export function DisconnectButton({
  accountId,
  targetId,
  kind,
  label,
}: {
  accountId: string;
  targetId: string;
  kind: "friend" | "invite";
  label: string;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState(false);
  const friend = kind === "friend";
  const question = friend
    ? `Remove ${label} from Friends? You’ll disappear from each other’s Friends pages. Public links will still work.`
    : `Cancel the invite ending in ${label}? This link will stop working.`;

  function disconnect() {
    if (!window.confirm(question)) return;
    startTransition(async () => {
      setError(false);
      try {
        const action = friend ? removeFriendAction : revokeInviteAction;
        const result = await action(accountId, targetId);
        if (result === "unavailable") {
          window.alert("This invite was already used, canceled or expired. Check your Friends list.");
        } else if (!result) setError(true);
      } catch {
        setError(true);
      }
    });
  }

  return (
    <div className="text-right text-xs">
      <button
        type="button"
        disabled={pending}
        onClick={disconnect}
        aria-label={friend ? `Remove ${label} from Friends` : `Cancel invite ending in ${label}`}
        className="py-2 font-medium text-neutral-400 hover:text-(--accent-soft) disabled:opacity-60"
      >
        {pending ? "Updating…" : friend ? "Remove friend" : "Cancel invite"}
      </button>
      {error && (
        <p role="alert" className="text-(--accent-soft)">
          Refresh and try again.
        </p>
      )}
    </div>
  );
}
