import { card, OG_SIZE, OG_TYPE } from "../_og/card";

export const alt = "My pledges on Tranche";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default function Image() {
  return card({
    eyebrow: "My pledges",
    title: "What you backed, and what you can take back.",
    line: "Connect a wallet to see your pledges, refunds and payouts.",
    segs: undefined,
    labels: undefined,
  });
}
