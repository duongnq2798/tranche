import { card, OG_SIZE, OG_TYPE } from "../_og/card";

export const alt = "Explore projects on Tranche";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default function Image() {
  return card({
    eyebrow: "Explore",
    title: "Projects you can back today.",
    line: "Every project shows its milestones, its reviewer and their record, read from the chain.",
    segs: undefined,
    labels: undefined,
  });
}
