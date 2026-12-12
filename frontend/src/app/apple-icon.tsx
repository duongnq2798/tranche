// Home-screen icon (iOS also shows it where it ignores SVG favicons): the
// same three rising bars as the logo and icon.svg.
import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

const bar = (height: number, opacity: number) => (
  <div style={{ width: 30, height, borderRadius: 8, background: "#ECECE2", opacity }} />
);

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "flex-end",
          justifyContent: "center",
          gap: 13,
          paddingBottom: 34,
          background: "#281E15",
        }}
      >
        {bar(50, 0.45)}
        {bar(82, 0.72)}
        {bar(112, 1)}
      </div>
    ),
    size,
  );
}
