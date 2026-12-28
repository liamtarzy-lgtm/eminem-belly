import { ImageResponse } from "next/og";
import { notFound } from "next/navigation";
import { getMatchup } from "@/lib/matchups/data";
import type { MatchupItem } from "@/lib/matchups/types";

export const alt = "Which would you pick? A head-to-head matchup on SongRanker";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

function shorten(text: string, max: number) {
  const chars = Array.from(text);
  return chars.length > max ? chars.slice(0, max - 1).join("").trimEnd() + "…" : text;
}

function Card({ item }: { item: MatchupItem }) {
  return (
    <div style={{
      display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
      width: 478, height: 300, padding: 28, border: "2px solid #393939", borderRadius: 32,
      background: "#191919", textAlign: "center", wordBreak: "break-word",
    }}>
      <div style={{ fontSize: item.title.length > 26 ? 36 : 48, fontWeight: 700 }}>
        {shorten(item.title, 48)}
      </div>
      {item.subtitle && (
        <div style={{ marginTop: 18, fontSize: 28, color: "#bcbcbc" }}>{shorten(item.subtitle, 26)}</div>
      )}
    </div>
  );
}

// Messaging apps get the choices without a viewer session or any reply data.
export default async function MatchupImage({ params }: { params: Promise<{ token: string }> }) {
  const matchup = await getMatchup((await params).token, null);
  if (!matchup) notFound();
  return new ImageResponse(
    <div style={{
      display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
      background: "#0a0a0a", width: "100%", height: "100%", color: "#f5f5f5", fontFamily: "sans-serif",
    }}>
      <div style={{ display: "flex", fontSize: 42, fontWeight: 700 }}>
        Song<span style={{ color: "#ff5959" }}>Ranker</span>
      </div>
      <div style={{ marginTop: 14, fontSize: 70, fontWeight: 700, letterSpacing: -3 }}>Which would you pick?</div>
      <div style={{ display: "flex", alignItems: "center", marginTop: 48 }}>
        <Card item={matchup.items[0]} />
        <div style={{ margin: "0 28px", fontSize: 40, fontWeight: 700, color: "#ff5959" }}>VS</div>
        <Card item={matchup.items[1]} />
      </div>
    </div>,
    size,
  );
}
