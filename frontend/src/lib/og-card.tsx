import { ImageResponse } from "next/og";

// Share images (Open Graph) for pages that have their own title: calculators and research guides. Same colours as the site-wide
// image in app/opengraph-image.tsx, with the page's own title so a shared link says what it opens.
export const OG_SIZE = { width: 1200, height: 630 };

export function ogCard({ eyebrow, title, footer }: { eyebrow: string; title: string; footer: string }): ImageResponse {
  const fontSize = title.length > 48 ? 60 : 72;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 80,
          background: "#112D35",
          color: "#F6F8F7",
        }}
      >
        <div style={{ display: "flex", fontSize: 30, color: "#C58A36", fontWeight: 600 }}>{eyebrow}</div>
        <div style={{ display: "flex", fontSize, fontWeight: 700, lineHeight: 1.15 }}>{title}</div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 30, color: "#DCE8E4" }}>
          <div style={{ display: "flex", fontSize: 44, fontWeight: 700, color: "#F6F8F7" }}>ToProt</div>
          <div style={{ display: "flex" }}>{footer}</div>
        </div>
      </div>
    ),
    OG_SIZE,
  );
}
