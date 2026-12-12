import { card, OG_SIZE, OG_TYPE } from "../_og/card";

export const alt = "Start a project on Tranche";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default function Image() {
  return card({
    eyebrow: "For creators",
    title: "Raise money in milestones.",
    line: "Split your project into parts, set a review date for each, and choose who reviews them.",
    segs: undefined,
    labels: ["Part 1", "Part 2", "Part 3"],
  });
}
