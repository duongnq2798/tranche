// The share card every page shows on X, Telegram, Discord and the rest: one
// headline, one line under it, the tranche bar, the address. 1200 × 630.
import { ImageResponse } from "next/og";

import { BVP_400, BVP_600, NEWSREADER_500 } from "./fonts";

export const OG_SIZE = { width: 1200, height: 630 };
export const OG_TYPE = "image/png";

const C = {
  night: "#281E15",
  deep: "#1C150F",
  cream: "#ECECE2",
  dim: "rgba(236,236,226,.62)",
  faint: "rgba(236,236,226,.14)",
  copper: "#C0653A",
  copperSoft: "#E08A5E",
  paid: "#9FCBA8",
  back: "#F0B86A",
};

export type Seg = { bps: number; tone: "paid" | "next" | "back" | "locked" | "fill"; fill?: number };

const DEFAULT_SEGS: Seg[] = [
  { bps: 3000, tone: "paid" },
  { bps: 4000, tone: "next" },
  { bps: 3000, tone: "locked" },
];

let loaded: { serif: Buffer; sans: Buffer; sansBold: Buffer } | null = null;

function fonts() {
  loaded ??= {
    serif: Buffer.from(NEWSREADER_500, "base64"),
    sans: Buffer.from(BVP_400, "base64"),
    sansBold: Buffer.from(BVP_600, "base64"),
  };
  return [
    { name: "Newsreader", data: loaded.serif, weight: 500 as const, style: "normal" as const },
    { name: "BVP", data: loaded.sans, weight: 400 as const, style: "normal" as const },
    { name: "BVP", data: loaded.sansBold, weight: 600 as const, style: "normal" as const },
  ];
}

function segColor(s: Seg): string {
  if (s.tone === "paid") return C.paid;
  if (s.tone === "back") return C.back;
  if (s.tone === "next") return C.copper;
  return C.faint;
}

function Bar({ segs, labels }: { segs: Seg[]; labels?: string[] }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", width: "100%" }}>
      <div style={{ display: "flex", width: "100%", height: 22, gap: 8 }}>
        {segs.map((s, i) => (
          <div
            key={i}
            style={{
              display: "flex",
              flexGrow: s.bps,
              flexBasis: 0,
              height: 22,
              borderRadius: 11,
              background: C.faint,
              overflow: "hidden",
            }}
          >
            <div
              style={{
                display: "flex",
                width: `${Math.round((s.tone === "fill" ? (s.fill ?? 0) : 1) * 100)}%`,
                height: 22,
                background: s.tone === "fill" ? C.copper : segColor(s),
              }}
            />
          </div>
        ))}
      </div>
      {labels ? (
        <div style={{ display: "flex", width: "100%", gap: 8, marginTop: 14 }}>
          {segs.map((s, i) => (
            <div key={i} style={{ display: "flex", flexGrow: s.bps, flexBasis: 0, fontSize: 22, color: C.dim }}>
              {labels[i] ?? ""}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export type CardInput = {
  eyebrow: string;
  title: string;
  line?: string;
  segs?: Seg[];
  labels?: string[];
  /** A big number on the right, such as "62%". */
  stat?: { value: string; label: string };
};

export async function card({ eyebrow, title, line, segs, labels, stat }: CardInput) {
  const size = title.length > 52 ? 58 : title.length > 30 ? 68 : 86;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px 56px",
          background: `radial-gradient(1100px 620px at 88% -10%, rgba(192,101,58,.34), rgba(192,101,58,0) 60%), linear-gradient(160deg, ${C.night} 0%, ${C.deep} 100%)`,
          color: C.cream,
          fontFamily: "BVP",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div style={{ display: "flex", gap: 4 }}>
              <div style={{ width: 10, height: 34, borderRadius: 5, background: C.paid }} />
              <div style={{ width: 10, height: 34, borderRadius: 5, background: C.copper }} />
              <div style={{ width: 10, height: 34, borderRadius: 5, background: C.faint }} />
            </div>
            <div style={{ fontFamily: "Newsreader", fontSize: 38, letterSpacing: -0.5 }}>Tranche</div>
          </div>
          <div style={{ display: "flex", fontSize: 22, fontWeight: 600, color: C.copperSoft, letterSpacing: 2.5, textTransform: "uppercase" }}>
            {eyebrow}
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 48 }}>
          <div style={{ display: "flex", flexDirection: "column", maxWidth: stat ? 760 : 1020 }}>
            <div
              style={{
                display: "flex",
                fontFamily: "Newsreader",
                fontSize: size,
                lineHeight: 1.02,
                letterSpacing: -2,
              }}
            >
              {title}
            </div>
            {line ? <div style={{ display: "flex", marginTop: 22, fontSize: 30, lineHeight: 1.35, color: C.dim }}>{line}</div> : null}
          </div>
          {stat ? (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
              <div style={{ display: "flex", fontFamily: "Newsreader", fontSize: 120, lineHeight: 1, color: C.cream }}>{stat.value}</div>
              <div style={{ display: "flex", fontSize: 24, color: C.dim, marginTop: 6 }}>{stat.label}</div>
            </div>
          ) : null}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 26 }}>
          <Bar segs={segs ?? DEFAULT_SEGS} labels={labels} />
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 22, color: C.dim }}>
            <div style={{ display: "flex" }}>Built on Cardano · open source</div>
            <div style={{ display: "flex", color: C.cream, fontWeight: 600 }}>tranche-bay.vercel.app</div>
          </div>
        </div>
      </div>
    ),
    { ...OG_SIZE, fonts: fonts() },
  );
}
