// Two slow columns of photos, one per kind of work people fund with
// milestones. Decorative: the chip list next to it is the readable version.
import Image from "next/image";

const LEFT = [
  { src: "/img/k-opensource.webp", label: "Open-source tools" },
  { src: "/img/k-school.webp", label: "School supplies" },
  { src: "/img/k-water.webp", label: "Clean water" },
  { src: "/img/k-music.webp", label: "Music albums" },
];
const RIGHT = [
  { src: "/img/k-research.webp", label: "Research grants" },
  { src: "/img/k-hardware.webp", label: "Hardware prototypes" },
  { src: "/img/k-film.webp", label: "Documentaries" },
  { src: "/img/solar.webp", label: "Community solar" },
];

function Column({ items, reverse }: { items: typeof LEFT; reverse?: boolean }) {
  // The list is drawn twice so the loop has no seam.
  const loop = [...items, ...items];
  return (
    <div className={`reel-col${reverse ? " rev" : ""}`}>
      {loop.map((it, i) => (
        <figure key={i} className="reel-tile">
          <Image src={it.src} alt="" fill sizes="220px" style={{ objectFit: "cover" }} />
          <figcaption>{it.label}</figcaption>
        </figure>
      ))}
    </div>
  );
}

export function KindsReel() {
  return (
    <div className="reel" aria-hidden="true">
      <Column items={LEFT} />
      <Column items={RIGHT} reverse />
    </div>
  );
}
