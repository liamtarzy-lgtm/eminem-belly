// Included in the existing hashed script so the first matchup never waits for
// analytics. Static labels only. Pinning IDs, search strings and picks stay out.
export const playAnalytics = String.raw`
const isRound = !!document.getElementById("match");
const invited = isRound && new URLSearchParams(location.search).get("via") === "challenge";
function measure(name, fields = {}) {
  if (!document.body.hasAttribute("data-measure")) return;
  try {
    const queue = window.songRankerHits ??= [];
    if ((queue.length ?? 0) < 100) queue.push([name, isRound ? "/play/round" : "/play", {
      kind: "songs", surface: invited ? "challenge" : "play", ...fields
    }]);
  } catch {}
}
function showPage() {
  if (document.visibilityState !== "visible") return;
  document.removeEventListener("visibilitychange", showPage);
  measure("page_view");
  if (invited) measure("challenge_opened");
}
document.addEventListener("visibilitychange", showPage);
showPage();
`;
