import { ImageResponse } from "next/og";
import { notFound } from "next/navigation";
import { matchupArtwork } from "@/lib/matchups/artwork";
import { getMatchup } from "@/lib/matchups/data";
import type { MatchupItem } from "@/lib/matchups/types";

export const alt = "Which would you pick? A head-to-head matchup on SongRanker";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

function Card({ item, art, square }: { item: MatchupItem; art: string | null; square: boolean }) {
  const width = square ? 312 : 208;
  const title = square && item.title.length > 35
    ? item.title.replace(/\s+\(from .+\)$/i, "")
    : item.title;
  return (
    <div style={{
      display: "flex", flexDirection: "column", alignItems: "center",
      width: 510, textAlign: "center", wordBreak: "break-word",
    }}>
      {art ? (
        // ImageResponse embeds both covers into the single PNG fetched by link previews.
        <img src={art} alt="" width={width} height={312} style={{
          borderRadius: 18, objectFit: "cover", boxShadow: "0 10px 30px #00000066",
        }} />
      ) : (
        <div style={{
          display: "flex", alignItems: "center", justifyContent: "center",
          width, height: 312, borderRadius: 18, border: "2px solid #49363a",
          backgroundImage: "linear-gradient(145deg, #482629, #191919)", color: "#ffaaaa", fontSize: 130,
        }}>
          {Array.from(title.trim())[0]?.toUpperCase()}
        </div>
      )}
      <div style={{
        marginTop: 18, fontSize: title.length > 24 ? 34 : 42, lineHeight: 1.1,
        display: "block", fontWeight: 700, letterSpacing: -1, lineClamp: 2, overflow: "hidden",
      }}>
        {title}
      </div>
      {item.subtitle && (
        <div style={{ display: "block", marginTop: 5, fontSize: 29, color: "#c2c2c2", lineClamp: 1, overflow: "hidden" }}>
          {item.subtitle}
        </div>
      )}
    </div>
  );
}

// Messaging apps get the choices without a viewer session or any reply data.
export default async function MatchupImage({ params }: { params: Promise<{ token: string }> }) {
  const matchup = await getMatchup((await params).token, null);
  if (!matchup) notFound();
  const { items, kind } = matchup;
  const [left, right] = await Promise.all(items.map((item) => matchupArtwork(item.image)));
  return new ImageResponse(
    <div style={{
      display: "flex", flexDirection: "column", alignItems: "center", paddingTop: 25,
      backgroundImage: "linear-gradient(180deg, #201315, #0a0a0a 70%)",
      width: "100%", height: "100%", color: "#f5f5f5", fontFamily: "sans-serif",
    }}>
      <div style={{ display: "flex", fontSize: 34, fontWeight: 700 }}>
        Song<span style={{ color: "#ff5959" }}>Ranker</span>
      </div>
      <div style={{ fontSize: 56, fontWeight: 700, letterSpacing: -2 }}>Which would you pick?</div>
      <div style={{ display: "flex", alignItems: "flex-start", marginTop: 20 }}>
        <Card item={items[0]} art={left} square={kind === "songs"} />
        <div style={{
          display: "flex", alignItems: "center", justifyContent: "center", marginTop: 108,
          width: 96, height: 96, borderRadius: 48, border: "2px solid #543539",
          background: "#271619", fontSize: 39, fontWeight: 700, color: "#ff706a",
        }}>VS</div>
        <Card item={items[1]} art={right} square={kind === "songs"} />
      </div>
    </div>,
    {
      ...size,
      // A temporary outage on an artwork host shouldn't cache a placeholder for a year.
      headers: { "Cache-Control": left && right ? "public, max-age=86400" : "public, max-age=60" },
    },
  );
}
