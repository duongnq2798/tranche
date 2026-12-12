// Project cover pictures, drawn here so a project page never loads an image
// from an address a creator chose. A project names one in its launch
// metadata ("solar"); see coverFor in lib/covers.ts.
import type { ReactNode } from "react";

import type { CoverName } from "@/lib/covers";

const W = 640;
const H = 360;

/** Soft rolling ground, back to front. */
function Hills({ back, front }: { back: string; front: string }) {
  return (
    <>
      <path d="M0 262 C 90 236, 170 248, 250 232 S 420 214, 500 230 S 600 246, 640 238 L640 360 L0 360 Z" fill={back} />
      <path d="M0 300 C 120 280, 230 298, 340 286 S 540 270, 640 288 L640 360 L0 360 Z" fill={front} />
    </>
  );
}

function Sky({ id, top, bottom }: { id: string; top: string; bottom: string }) {
  return (
    <>
      <defs>
        <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={top} />
          <stop offset="1" stopColor={bottom} />
        </linearGradient>
      </defs>
      <rect width={W} height={H} fill={`url(#${id}-sky)`} />
    </>
  );
}

function Tree({ x, y, r = 16, c = "#5E8A62" }: { x: number; y: number; r?: number; c?: string }) {
  return (
    <g>
      <rect x={x - 2} y={y} width="4" height={r * 0.9} rx="2" fill="#6B4A33" />
      <circle cx={x} cy={y - r * 0.35} r={r} fill={c} />
      <circle cx={x - r * 0.35} cy={y - r * 0.6} r={r * 0.45} fill="#fff" opacity=".12" />
    </g>
  );
}

const ART: Record<CoverName, () => ReactNode> = {
  solar: () => (
    <>
      <Sky id="so" top="#FBE6CF" bottom="#F2B98A" />
      <circle cx="500" cy="96" r="54" fill="#FFF4E4" />
      <circle cx="500" cy="96" r="86" fill="#FFF4E4" opacity=".25" />
      <Hills back="#D9A87E" front="#B98760" />
      {/* the school */}
      <rect x="196" y="196" width="228" height="96" fill="#FAF3EA" />
      <rect x="196" y="196" width="228" height="10" fill="#EADCCB" />
      <path d="M180 200 L310 128 L440 200 Z" fill="#8F4A2B" />
      {/* panels on the roof */}
      <g transform="translate(226 150) skewX(-28)">
        {[0, 1, 2, 3].map((i) => (
          <g key={i}>
            <rect x={i * 40} y="0" width="36" height="34" rx="2" fill="#2E3B4E" />
            <path d={`M${i * 40 + 12} 0 V34 M${i * 40 + 24} 0 V34 M${i * 40} 17 H${i * 40 + 36}`} stroke="#6E86A3" strokeWidth="1.2" />
          </g>
        ))}
      </g>
      <rect x="292" y="238" width="36" height="54" fill="#C0653A" />
      {[214, 254, 352, 392].map((x) => (
        <rect key={x} x={x} y="226" width="24" height="24" rx="2" fill="#F0B86A" />
      ))}
      <Tree x={130} y={262} r={22} />
      <Tree x={500} y={266} r={18} c="#6F9A70" />
      <Tree x={540} y={272} r={13} />
    </>
  ),

  garden: () => (
    <>
      <Sky id="ga" top="#EEF2E6" bottom="#D9E4CF" />
      <circle cx="120" cy="80" r="40" fill="#FFF6E4" />
      <Hills back="#B7CBA6" front="#9AB489" />
      {/* rain tank */}
      <rect x="470" y="150" width="86" height="130" rx="10" fill="#4F7F7A" />
      <rect x="470" y="150" width="86" height="16" rx="8" fill="#3F6964" />
      <rect x="482" y="180" width="8" height="84" rx="4" fill="#A9C9C3" opacity=".6" />
      <path d="M470 236 H446 V292" stroke="#3F6964" strokeWidth="6" fill="none" strokeLinecap="round" />
      {/* raised beds */}
      {[0, 1, 2].map((i) => (
        <g key={i} transform={`translate(${70 + i * 128} ${236 + (i % 2) * 6})`}>
          <rect x="0" y="22" width="112" height="32" rx="4" fill="#8A5A3A" />
          <rect x="0" y="22" width="112" height="7" rx="3" fill="#A7714C" />
          {[14, 36, 58, 80, 100].map((x, j) => (
            <g key={x}>
              <path d={`M${x} 24 C ${x - 10} 6, ${x - 4} -6, ${x} -10 C ${x + 4} -6, ${x + 10} 6, ${x} 24`} fill={j % 2 ? "#2F6B47" : "#5E9A68"} />
              {i === 1 && j % 2 === 0 && <circle cx={x + 6} cy="2" r="4" fill="#C0653A" />}
            </g>
          ))}
        </g>
      ))}
    </>
  ),

  code: () => (
    <>
      <Sky id="co" top="#1C150F" bottom="#3A2619" />
      <g opacity=".5" fill="#F3C9A6">
        {[
          [60, 50],
          [140, 90],
          [580, 60],
          [520, 120],
          [600, 300],
          [40, 280],
        ].map(([x, y]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r="1.6" />
        ))}
      </g>
      <g transform="translate(150 70)">
        <rect width="340" height="220" rx="14" fill="#2E2219" />
        <rect width="340" height="34" rx="14" fill="#3D2D21" />
        <rect y="20" width="340" height="14" fill="#3D2D21" />
        {["#C0653A", "#F0B86A", "#9FCBA8"].map((c, i) => (
          <circle key={c} cx={22 + i * 18} cy="17" r="5" fill={c} />
        ))}
        {[
          [24, 64, 60, "#E8955E"],
          [94, 64, 120, "#ECECE2"],
          [44, 92, 90, "#9FCBA8"],
          [144, 92, 70, "#ECECE2"],
          [44, 120, 150, "#F0B86A"],
          [44, 148, 80, "#ECECE2"],
          [134, 148, 110, "#9FCBA8"],
          [24, 176, 40, "#E8955E"],
        ].map(([x, y, w, c]) => (
          <rect key={`${x}-${y}`} x={x as number} y={(y as number) - 5} width={w as number} height="10" rx="5" fill={c as string} opacity=".85" />
        ))}
        <rect x="74" y="171" width="3" height="14" fill="#F7DCC3" />
      </g>
      <text x="96" y="210" fontFamily="ui-monospace, monospace" fontSize="64" fill="#C0653A" opacity=".5">{"{"}</text>
      <text x="508" y="210" fontFamily="ui-monospace, monospace" fontSize="64" fill="#C0653A" opacity=".5">{"}"}</text>
    </>
  ),

  water: () => (
    <>
      <Sky id="wa" top="#E7F0EE" bottom="#C6DCD7" />
      <circle cx="530" cy="78" r="34" fill="#FFF8EC" />
      <Hills back="#9FC0B8" front="#7FA79D" />
      {/* filter station */}
      <rect x="250" y="168" width="140" height="118" rx="8" fill="#FAF6F0" />
      <path d="M236 172 L320 120 L404 172 Z" fill="#4F7F7A" />
      <rect x="290" y="210" width="60" height="76" rx="4" fill="#3F6964" />
      <circle cx="320" cy="242" r="16" fill="#A9C9C3" />
      <path d="M320 232 C 314 240, 312 246, 320 252 C 328 246, 326 240, 320 232 Z" fill="#FAF6F0" />
      {/* tank on legs */}
      <g transform="translate(430 120)">
        <rect x="6" y="56" width="4" height="110" fill="#6B5E52" />
        <rect x="62" y="56" width="4" height="110" fill="#6B5E52" />
        <path d="M8 120 L64 90 M8 90 L64 120" stroke="#6B5E52" strokeWidth="3" />
        <rect x="0" y="0" width="72" height="60" rx="10" fill="#4F7F7A" />
        <rect x="10" y="10" width="8" height="40" rx="4" fill="#A9C9C3" opacity=".6" />
      </g>
      {/* drops */}
      {[
        [150, 200, 1],
        [180, 240, 0.8],
        [128, 256, 0.7],
      ].map(([x, y, s]) => (
        <path key={x} transform={`translate(${x} ${y}) scale(${s})`} d="M0 -22 C -10 -6, -14 2, 0 12 C 14 2, 10 -6, 0 -22 Z" fill="#4F7F7A" opacity=".8" />
      ))}
    </>
  ),

  film: () => (
    <>
      <Sky id="fi" top="#F6D9BE" bottom="#D98A5C" />
      <circle cx="320" cy="210" r="96" fill="#FBE4CC" opacity=".8" />
      {/* river delta fields */}
      <path d="M0 250 C 120 236, 220 244, 320 238 S 520 230, 640 242 L640 360 L0 360 Z" fill="#7E9C5E" />
      <path d="M0 290 C 160 276, 260 296, 380 284 S 560 272, 640 286 L640 360 L0 360 Z" fill="#5F7F48" />
      <path d="M180 360 C 240 320, 300 300, 360 292 S 520 270, 640 266" stroke="#E7F0EE" strokeOpacity=".7" strokeWidth="10" fill="none" />
      {/* camera on tripod */}
      <g transform="translate(108 132)">
        <path d="M54 92 L26 196 M54 92 L84 196 M54 92 L56 200" stroke="#281E15" strokeWidth="5" strokeLinecap="round" />
        <rect x="12" y="44" width="96" height="56" rx="8" fill="#281E15" />
        <circle cx="34" cy="30" r="20" fill="#3D2D21" stroke="#281E15" strokeWidth="5" />
        <circle cx="78" cy="30" r="20" fill="#3D2D21" stroke="#281E15" strokeWidth="5" />
        <rect x="108" y="58" width="26" height="28" fill="#3D2D21" />
        <circle cx="122" cy="72" r="8" fill="#C0653A" />
      </g>
      {/* film strip */}
      <g transform="translate(400 74) rotate(-8)">
        <rect width="200" height="64" rx="4" fill="#281E15" />
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => (
          <g key={i}>
            <rect x={8 + i * 19} y="5" width="9" height="7" rx="1.5" fill="#F6D9BE" />
            <rect x={8 + i * 19} y="52" width="9" height="7" rx="1.5" fill="#F6D9BE" />
          </g>
        ))}
        {[0, 1, 2].map((i) => (
          <rect key={i} x={10 + i * 64} y="16" width="56" height="32" rx="2" fill={["#E8955E", "#9FCBA8", "#F0B86A"][i]} opacity=".85" />
        ))}
      </g>
    </>
  ),

  music: () => (
    <>
      <Sky id="mu" top="#3A2619" bottom="#8F4A2B" />
      <g stroke="#F3C9A6" strokeOpacity=".5" strokeWidth="3" fill="none" strokeLinecap="round">
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => {
          const h = [18, 34, 52, 28, 64, 40, 22, 48, 70, 36, 24, 44][i]!;
          return <path key={i} d={`M${384 + i * 20} ${180 - h} V${180 + h}`} />;
        })}
      </g>
      {/* the record */}
      <g transform="translate(230 180)">
        <circle r="128" fill="#1C150F" />
        {[112, 96, 82, 68].map((r) => (
          <circle key={r} r={r} fill="none" stroke="#3D2D21" strokeWidth="2" />
        ))}
        <path d="M-90 -60 A 108 108 0 0 1 -20 -106" stroke="#ECECE2" strokeOpacity=".18" strokeWidth="6" fill="none" strokeLinecap="round" />
        <circle r="42" fill="#E8955E" />
        <circle r="42" fill="none" stroke="#F0B86A" strokeWidth="6" opacity=".6" />
        <circle r="6" fill="#1C150F" />
      </g>
      {/* notes */}
      <g fill="#F7DCC3">
        <circle cx="540" cy="92" r="9" />
        <rect x="547" y="52" width="3.5" height="40" />
        <circle cx="586" cy="80" r="9" />
        <rect x="593" y="40" width="3.5" height="40" />
        <path d="M549 52 L597 40 V48 L549 60 Z" />
      </g>
    </>
  ),

  game: () => (
    <>
      <Sky id="gm" top="#2B2140" bottom="#6A4A6E" />
      <g fill="#F7DCC3">
        {[
          [60, 40],
          [180, 70],
          [300, 36],
          [420, 64],
          [560, 44],
          [600, 110],
          [110, 120],
        ].map(([x, y]) => (
          <rect key={`${x}-${y}`} x={x} y={y} width="4" height="4" />
        ))}
      </g>
      <rect x="500" y="56" width="40" height="40" fill="#F0B86A" />
      <rect x="508" y="64" width="12" height="12" fill="#F7DCC3" />
      {/* pixel hills */}
      <path d="M0 260 H40 V244 H80 V228 H120 V244 H160 V212 H200 V228 H240 V244 H280 V228 H320 V212 H360 V196 H400 V212 H440 V228 H480 V244 H520 V228 H560 V244 H600 V260 H640 V360 H0 Z" fill="#4A6B4F" />
      <path d="M0 300 H60 V288 H120 V276 H200 V288 H280 V276 H360 V288 H440 V276 H520 V288 H600 V300 H640 V360 H0 Z" fill="#35503A" />
      {/* the lantern keeper */}
      <g transform="translate(300 214)">
        <rect x="0" y="-24" width="24" height="24" fill="#E8955E" />
        <rect x="4" y="-20" width="6" height="6" fill="#1C150F" />
        <rect x="14" y="-20" width="6" height="6" fill="#1C150F" />
        <rect x="-4" y="0" width="32" height="28" fill="#C0653A" />
        <rect x="32" y="4" width="10" height="14" fill="#F0B86A" />
        <rect x="34" y="-2" width="6" height="6" fill="#8A5200" />
        <circle cx="37" cy="11" r="24" fill="#F0B86A" opacity=".18" />
      </g>
      {/* coins */}
      {[140, 190, 470].map((x) => (
        <g key={x}>
          <rect x={x} y="180" width="14" height="14" fill="#F0B86A" />
          <rect x={x + 4} y="184" width="6" height="6" fill="#F7DCC3" />
        </g>
      ))}
    </>
  ),

  research: () => (
    <>
      <Sky id="re" top="#F4F0EA" bottom="#E3D6C3" />
      {/* coffee rows on the slope */}
      <path d="M0 230 C 160 200, 320 220, 640 190 L640 360 L0 360 Z" fill="#7E9C5E" />
      {[0, 1, 2, 3, 4].map((i) => (
        <path key={i} d={`M0 ${250 + i * 24} C 160 ${222 + i * 24}, 320 ${242 + i * 24}, 640 ${212 + i * 24}`} stroke="#5F7F48" strokeWidth="9" strokeDasharray="16 10" strokeLinecap="round" fill="none" />
      ))}
      {/* the flask and the chart */}
      <g transform="translate(150 64)">
        <path d="M44 0 H76 V54 L112 132 C 118 146, 110 156, 96 156 H24 C 10 156, 2 146, 8 132 L44 54 Z" fill="#FAF6F0" stroke="#281E15" strokeWidth="4" />
        <path d="M22 116 H98 L108 136 C 112 146, 106 152, 96 152 H24 C 14 152, 8 146, 12 136 Z" fill="#C0653A" opacity=".85" />
        <circle cx="48" cy="98" r="6" fill="#C0653A" opacity=".5" />
        <circle cx="70" cy="80" r="4" fill="#C0653A" opacity=".4" />
        <rect x="38" y="-6" width="44" height="10" rx="3" fill="#281E15" />
      </g>
      <g transform="translate(340 70)">
        <rect width="200" height="140" rx="12" fill="#FFFFFF" />
        <path d="M24 112 H180 M24 24 V112" stroke="#D8CCBC" strokeWidth="2" />
        <path d="M30 100 L64 84 L98 92 L132 58 L172 40" stroke="#2F6B47" strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        {[
          [64, 84],
          [98, 92],
          [132, 58],
          [172, 40],
        ].map(([x, y]) => (
          <circle key={x} cx={x} cy={y} r="5" fill="#2F6B47" />
        ))}
      </g>
    </>
  ),

  books: () => (
    <>
      <Sky id="bo" top="#FBEFE2" bottom="#F3D7BC" />
      <rect y="268" width={W} height="92" fill="#C9A27E" />
      <rect y="268" width={W} height="8" fill="#B38A66" />
      {/* the stack */}
      <g transform="translate(150 140)">
        {[
          [0, 104, 190, "#2F6B47"],
          [14, 74, 170, "#C0653A"],
          [-6, 44, 196, "#8A5200"],
          [20, 14, 160, "#4F7F7A"],
        ].map(([x, y, w, c]) => (
          <g key={y as number}>
            <rect x={x as number} y={y as number} width={w as number} height="28" rx="3" fill={c as string} />
            <rect x={(x as number) + (w as number) - 16} y={y as number} width="10" height="28" fill="#FAF6F0" opacity=".85" />
            <rect x={(x as number) + 16} y={(y as number) + 11} width={(w as number) * 0.4} height="5" rx="2.5" fill="#FAF6F0" opacity=".55" />
          </g>
        ))}
      </g>
      {/* two languages */}
      <g transform="translate(390 70)">
        <rect width="150" height="78" rx="18" fill="#FFFFFF" />
        <path d="M30 78 L22 104 L56 78 Z" fill="#FFFFFF" />
        <text x="75" y="52" textAnchor="middle" fontFamily="Georgia, serif" fontSize="34" fill="#281E15">Aa</text>
      </g>
      <g transform="translate(450 160)">
        <rect width="150" height="78" rx="18" fill="#281E15" />
        <path d="M120 78 L128 104 L94 78 Z" fill="#281E15" />
        <text x="75" y="52" textAnchor="middle" fontFamily="Georgia, serif" fontSize="34" fill="#F7DCC3">Ăâ</text>
      </g>
    </>
  ),

  hardware: () => (
    <>
      <Sky id="hw" top="#23312B" bottom="#2F4A3D" />
      <g stroke="#9FCBA8" strokeOpacity=".45" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M0 80 H120 L150 110 H250" />
        <path d="M0 280 H100 L140 240 H250" />
        <path d="M640 70 H520 L490 100 H390" />
        <path d="M640 290 H540 L500 250 H390" />
        <path d="M320 0 V90" />
        <path d="M320 270 V360" />
        <path d="M200 0 V60 L230 90" />
        <path d="M440 360 V300 L410 270" />
      </g>
      <g fill="#9FCBA8" opacity=".7">
        {[
          [250, 110],
          [250, 240],
          [390, 100],
          [390, 250],
          [320, 90],
          [320, 270],
        ].map(([x, y]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r="6" />
        ))}
      </g>
      {/* the chip */}
      <g transform="translate(250 110)">
        {[0, 1, 2, 3, 4].map((i) => (
          <g key={i} fill="#C9B79C">
            <rect x={18 + i * 24} y="-12" width="8" height="14" rx="2" />
            <rect x={18 + i * 24} y="138" width="8" height="14" rx="2" />
            <rect x="-12" y={18 + i * 24} width="14" height="8" rx="2" />
            <rect x="138" y={18 + i * 24} width="14" height="8" rx="2" />
          </g>
        ))}
        <rect width="140" height="140" rx="12" fill="#1C150F" />
        <rect x="22" y="22" width="96" height="96" rx="8" fill="#2B1D14" stroke="#C0653A" strokeWidth="2" />
        {/* an air-quality reading */}
        <path d="M36 82 C 50 82, 52 58, 66 58 S 84 90, 98 74 L 106 70" stroke="#9FCBA8" strokeWidth="4" fill="none" strokeLinecap="round" />
        <circle cx="106" cy="70" r="5" fill="#F0B86A" />
      </g>
    </>
  ),

  trail: () => (
    <>
      <Sky id="tr" top="#2A1D14" bottom="#7E4326" />
      <circle cx="430" cy="250" r="140" fill="#E8955E" opacity=".18" />
      <path d="M0 250 L80 222 L150 232 L230 182 L300 206 L370 150 L430 176 L500 132 L560 166 L640 150 L640 360 L0 360 Z" fill="#9C4F2C" opacity=".8" />
      <path d="M0 290 L100 254 L190 272 L290 232 L380 262 L470 236 L560 270 L640 252 L640 360 L0 360 Z" fill="#4A2D1E" />
      <path d="M0 324 C 140 296, 260 316, 380 300 S 560 286, 640 300 L640 360 L0 360 Z" fill="#2B1D14" />
      <path d="M120 300 C 200 270, 240 250, 300 236 S 420 190, 500 170" fill="none" stroke="#F3C9A6" strokeOpacity=".7" strokeWidth="2.5" strokeDasharray="2 9" strokeLinecap="round" />
      {[
        [300, 236, 5],
        [410, 196, 5],
        [500, 170, 6],
      ].map(([x, y, r]) => (
        <g key={x}>
          <circle cx={x} cy={y} r={r} fill="#F7DCC3" />
          <circle cx={x} cy={y} r={(r as number) + 9} fill="none" stroke="#F7DCC3" strokeOpacity=".4" />
        </g>
      ))}
    </>
  ),
};

/** A project's cover picture. Decorative: the title next to it says what it is. */
export function Cover({ name, className }: { name: CoverName; className?: string }) {
  return (
    <svg className={className} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      {ART[name]()}
    </svg>
  );
}
