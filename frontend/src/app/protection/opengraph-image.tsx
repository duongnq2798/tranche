import { card, OG_SIZE, OG_TYPE } from "../_og/card";

export const alt = "How your money is protected on Tranche";
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default function Image() {
  return card({
    eyebrow: "How you’re protected",
    title: "Your refund needs nobody’s permission.",
    line: "Rejected or never reviewed, the unpaid share goes back to backers. Not even Tranche can stop it.",
    segs: [{ bps: 3000, tone: "paid" }, { bps: 4000, tone: "back" }, { bps: 3000, tone: "back" }],
    labels: ["Paid", "Back to backers", "Back to backers"],
  });
}
