import { ImageResponse } from "next/og";

export const alt = "Chest X-ray research demo. Not a medical device and not a diagnosis.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: 72,
          background: "#f1f5f9",
          color: "#0f172a",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", fontSize: 56, fontWeight: 700 }}>
          Chest X-ray research demo
        </div>
        <div style={{ display: "flex", marginTop: 24, fontSize: 28, color: "#92400e" }}>
          Not a medical device and not a diagnosis.
        </div>
      </div>
    ),
    size,
  );
}
