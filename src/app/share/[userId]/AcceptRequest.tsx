"use client";

import { track } from "@/lib/analytics";
import { isScreenKind } from "@/lib/screen/types";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { acceptInviteAction } from "@/lib/friends/actions";

export function AcceptRequest({
  accountId,
  senderId,
  listKey,
  requestRef,
  publicHref,
}: {
  accountId: string;
  senderId: string;
  listKey: string;
  requestRef: string;
  publicHref: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");

  function accept() {
    startTransition(async () => {
      setError("");
      try {
        const result = await acceptInviteAction(accountId, senderId, listKey, requestRef);
        if (result === "accepted" || result === "friends") {
          if (result === "accepted") {
            track("friend_accepted", { kind: isScreenKind(listKey) ? listKey : "songs", source: "invite" });
          }
          router.replace(publicHref, { scroll: false });
        } else if (result === "signed-out") setError("Your account changed. Refresh to continue.");
        else setError("This invite is no longer available.");
      } catch {
        setError("Couldn’t accept the invite. Try again.");
      }
    });
  }

  return (
    <>
      <button
        type="button"
        disabled={pending}
        onClick={accept}
        className="rounded-lg bg-(--accent) px-4 py-3 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
      >
        {pending ? "Accepting…" : "Accept friend request"}
      </button>
      {error && (
        <p role="alert" className="order-last w-full text-sm text-(--accent-soft)">
          {error}
        </p>
      )}
    </>
  );
}
