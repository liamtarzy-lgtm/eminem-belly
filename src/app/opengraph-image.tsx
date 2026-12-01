import { ImageResponse } from "next/og";

export const alt = "Song Ranker — rank any artist's songs, head to head";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Default link-preview card for every page that doesn't set its own.
export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          background: "#0a0a0a",
          color: "#f5f5f5",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", fontSize: 120, fontWeight: 900, letterSpacing: -4 }}>
          Song<span style={{ color: "#d70000", margin: "0 24px" }}>·</span>Ranker
        </div>
        <div style={{ display: "flex", marginTop: 24, fontSize: 44, color: "#8c8c8c" }}>
          Rank any artist&apos;s songs, head to head
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            marginTop: 64,
            fontSize: 40,
            fontWeight: 700,
          }}
        >
          <div
            style={{
              display: "flex",
              padding: "20px 44px",
              borderRadius: 24,
              border: "2px solid #2c2c2c",
              background: "#161616",
            }}
          >
            this song
          </div>
          <div style={{ display: "flex", margin: "0 32px", color: "#ff5959" }}>vs</div>
          <div
            style={{
              display: "flex",
              padding: "20px 44px",
              borderRadius: 24,
              border: "2px solid #2c2c2c",
              background: "#161616",
            }}
          >
            that song
          </div>
        </div>
      </div>
    ),
    { ...size },
  );
}
