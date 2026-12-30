"use client";

import { track } from "@/lib/analytics";
import { isScreenKind } from "@/lib/screen/types";
import { useEffect, useRef, useState } from "react";
import { openInviteAction } from "@/lib/friends/actions";

// Link previews and prefetches can follow the redirect. Reserve the invite
// only when the ranking is actually displayed in a top-level browser tab.
export function OpenInvite({
  accountId,
  senderId,
  listKey,
  requestRef,
  silent,
}: {
  accountId: string | null;
  senderId: string;
  listKey: string;
  requestRef: string;
  silent: boolean;
}) {
  const started = useRef(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    function open() {
      if (started.current || document.visibilityState !== "visible" || window !== window.top) return;
      started.current = true;
      openInviteAction(accountId, senderId, listKey, requestRef)
        .then((ok) => {
          if (!ok) setFailed(true);
          else track("friend_invite_opened", {
            kind: isScreenKind(listKey) ? listKey : "songs", source: accountId ? "signed_in" : "guest",
          });
        })
        .catch(() => setFailed(true));
    }
    open();
    document.addEventListener("visibilitychange", open);
    return () => document.removeEventListener("visibilitychange", open);
  }, [accountId, senderId, listKey, requestRef]);

  if (silent) return null;
  return (
    <p role="status" className="mb-5 text-center text-sm text-neutral-400">
      {failed ? (
        <>
          Couldn’t open this invite.{" "}
          <button type="button" className="underline" onClick={() => window.location.reload()}>
            Refresh to try again
          </button>
        </>
      ) : "Opening invite…"}
    </p>
  );
}
