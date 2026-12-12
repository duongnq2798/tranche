import { approvedCount, money, PHASE_LABEL, percentRaised, phaseOf, segmentsOf, titleOf } from "@/lib/view";
import { readCampaign } from "@/server/campaigns";

import { card, OG_SIZE, OG_TYPE, type Seg } from "../../_og/card";

export const alt = "A project on Tranche";
export const size = OG_SIZE;
export const contentType = OG_TYPE;
export const revalidate = 60;

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const c = /^[0-9a-f]{56}$/.test(id) ? (await readCampaign(id).catch(() => null))?.campaign : null;
  if (!c) {
    return card({ eyebrow: "Project", title: "Back the work, not the promise.", line: "Crowdfunding on Cardano, paid one milestone at a time." });
  }

  const phase = phaseOf(c, Date.now());
  const segs: Seg[] = segmentsOf(c).map((s) =>
    s.state === "collecting" ? { bps: s.bps, tone: "fill", fill: s.fill } : { bps: s.bps, tone: s.state },
  );
  const n = c.milestones.length;
  const paid = approvedCount(c);
  const reviewer = c.reviewer.kind === "committee" ? "Reviewed by a committee" : "Independent review";
  const collecting = c.status.kind === "fundraising";

  return card({
    eyebrow: PHASE_LABEL[phase],
    title: titleOf(c),
    line: collecting
      ? `${money(c, c.raised, { digits: 0 })} of ${money(c, c.goal, { digits: 0 })} · ${n} milestones · ${reviewer.toLowerCase()}`
      : `${paid} of ${n} milestones approved · ${money(c, c.released, { digits: 0 })} released · ${reviewer.toLowerCase()}`,
    segs,
    stat: collecting
      ? { value: `${Math.min(999, Math.round(percentRaised(c)))}%`, label: "of the goal" }
      : { value: `${paid}/${n}`, label: "parts paid" },
  });
}
