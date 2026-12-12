import { card, OG_SIZE, OG_TYPE } from "../_og/card";

export const alt = "Tranche help";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default function Image() {
  return card({
    eyebrow: "Help",
    title: "How Tranche works, in plain words.",
    line: "Pledging, reviews, refunds and wallets, step by step.",
    segs: undefined,
    labels: undefined,
  });
}
