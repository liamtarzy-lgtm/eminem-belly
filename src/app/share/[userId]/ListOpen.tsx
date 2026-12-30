"use client";

import { useState } from "react";
import type { Kind } from "@/lib/analytics/events";
import { Impression } from "@/app/_components/Impression";

// Reserve/accept refreshes can change both the URL and the relationship in
// place. Attribute the visit to its original entry, once per list and view.
export function ListOpen(props: {
  friends: boolean;
  kind: Kind;
  view: "list" | "tiers";
  source: "invite" | "public" | "shared";
}) {
  const [{ friends, kind, view, source }] = useState(props);
  return <Impression name={friends ? "friend_list_viewed" : "shared_list_viewed"} kind={kind} view={view} source={source} />;
}
