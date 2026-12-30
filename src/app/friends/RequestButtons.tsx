"use client";

import { track } from "@/lib/analytics";
import { useState, useTransition } from "react";
import { respondToRequestAction, sendFriendRequestAction } from "@/lib/friends/request-actions";
import type { PersonResult, RequestDecision, RequestTarget } from "@/lib/friends/requests";
import { SocialIcon } from "../_components/SocialIcon";

export function RequestButtons({
  accountId,
  target,
  name,
  status,
  requestId,
  refreshResultsAction,
}: {
  accountId: string;
  target?: RequestTarget;
  name: string;
  status: PersonResult["status"];
  requestId: string | null;
  refreshResultsAction?: () => Promise<void>;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");

  function update(operation: "send" | RequestDecision) {
    setError("");
    startTransition(async () => {
      try {
        const result =
          operation === "send"
            ? target && (await sendFriendRequestAction(accountId, target))
            : requestId && (await respondToRequestAction(accountId, requestId, operation));
        if (result === "signed-out") {
          setError("Your account changed. Refresh to continue.");
        } else if (!result || result === "invalid") {
          setError("This request is unavailable. Refresh to check.");
        } else {
          if (result === "sent") {
            track("friend_request_sent", { source: target && "token" in target ? "search" : "shared" });
          } else if (result === "success" && operation === "accept") {
            track("friend_accepted", { source: "request" });
          }
          // Server-rendered lists update through revalidation. Only live search
          // needs to fetch fresh results after a change.
          await refreshResultsAction?.();
        }
      } catch {
        setError("Couldn’t update the request. Try again.");
      }
    });
  }

  const primary =
    "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-(--accent) px-3.5 font-semibold text-white hover:bg-red-700 disabled:opacity-60";
  const secondary =
    "min-h-10 px-2 font-medium text-neutral-400 hover:text-foreground disabled:opacity-60";

  return (
    <div className="flex flex-col gap-1 text-sm">
      <div className="flex flex-wrap items-center gap-2" aria-busy={pending}>
        {status === "none" && (
          <button
            type="button"
            className={primary}
            disabled={pending}
            aria-label={`Add friend, ${name}`}
            onClick={() => update("send")}
          >
            <SocialIcon name="invite" size={16} />
            {pending ? "Sending…" : "Add friend"}
          </button>
        )}
        {status === "incoming" && (
          <>
            <button
              type="button"
              className={primary}
              disabled={pending}
              aria-label={`Accept friend request from ${name}`}
              onClick={() => update("accept")}
            >
              Accept
            </button>
            <button
              type="button"
              className={secondary}
              disabled={pending}
              aria-label={`Decline friend request from ${name}`}
              onClick={() => update("decline")}
            >
              Decline
            </button>
          </>
        )}
        {status === "outgoing" && (
          <>
            <span role="status" className="inline-flex items-center gap-1.5">
              <SocialIcon name="check" size={16} /> Request sent
            </span>
            <button
              type="button"
              className={secondary}
              disabled={pending}
              aria-label={`Cancel friend request to ${name}`}
              onClick={() => update("cancel")}
            >
              {pending ? "Canceling…" : "Cancel"}
            </button>
          </>
        )}
        {status === "friends" && (
          <span role="status" className="inline-flex items-center gap-1.5">
            <SocialIcon name="check" size={16} /> You’re friends
          </span>
        )}
      </div>
      {error && (
        <p role="alert" className="text-(--accent-soft)">
          {error}
        </p>
      )}
    </div>
  );
}
