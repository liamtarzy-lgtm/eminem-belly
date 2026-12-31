"use client";

import { useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { track } from "@/lib/analytics";
import { signInContext } from "@/lib/analytics/events";
import { isScreenKind } from "@/lib/screen/types";

export function Analytics() {
  const path = usePathname();
  const params = useSearchParams();
  const last = useRef<string | null>(null);
  useEffect(() => {
    const key = path + "?" + params.toString();
    function visit() {
      if (document.visibilityState !== "visible" || last.current === key) return;
      last.current = key;
      track("page_view");
      const category = path.slice(1);
      if (params.get("via") === "card" && path === "/taste-cards") {
        track("taste_card_arrival", { source: "profile" });
      } else if (params.get("via") === "card" && (path === "/" || isScreenKind(category))) {
        track("taste_card_arrival", { kind: isScreenKind(category) ? category : "songs" });
      }
      try {
        if (document.cookie.split("; ").includes("sr_login=1")) {
          document.cookie = "sr_login=; Path=/; Max-Age=0; SameSite=Lax";
          track("login", { ...signInContext(path), method: "google" });
        }
      } catch { /* Blocked cookie access must not interrupt a page visit. */ }
    }
    visit();
    document.addEventListener("visibilitychange", visit);
    return () => document.removeEventListener("visibilitychange", visit);
  }, [path, params]);

  useEffect(() => {
    function start(event: SubmitEvent) {
      const form = event.target;
      if (!(form instanceof HTMLFormElement) || !form.hasAttribute("data-google-login")) return;
      track("sign_in_started", { ...signInContext(form.dataset.googleLogin), method: "google" });
    }
    document.addEventListener("submit", start, true);
    return () => document.removeEventListener("submit", start, true);
  }, []);

  return null;
}
