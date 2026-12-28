import { ImageResponse } from "next/og";
import { SITE_OG_IMAGE } from "@/lib/site";

export function rankingImage(tagline: string, item: string) {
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
          Song<span style={{ color: "#ff5959" }}>Ranker</span>
        </div>
        <div style={{ display: "flex", marginTop: 24, fontSize: 44, color: "#8c8c8c" }}>
          {tagline}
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
            {`this ${item}`}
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
            {`that ${item}`}
          </div>
        </div>
      </div>
    ),
    { width: SITE_OG_IMAGE.width, height: SITE_OG_IMAGE.height },
  );
}
