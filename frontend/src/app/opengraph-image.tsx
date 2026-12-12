import { card, OG_SIZE, OG_TYPE } from "./_og/card";

export const alt = "Tranche: back the work, not the promise";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default function Image() {
  return card({
    eyebrow: "Milestone escrow",
    title: "Back the work, not the promise.",
    line: "Your pledge is paid out one milestone at a time, after a review. If a part fails, you take back what wasn’t paid.",
    segs: undefined,
    labels: ["Approved, paid", "Up for review", "Locked"],
  });
}
