import Link from "next/link";

import { type CampaignView, ada, percentRaised, phaseOf, relTime, titleOf } from "@/lib/view";

import { PhaseTag, TrancheBar, Untrusted } from "./bits";

export function CampaignCard({ c, now }: { c: CampaignView; now: number }) {
  const phase = phaseOf(c, now);
  const when =
    phase === "collecting"
      ? `closes ${relTime(c.deadline, now)}`
      : phase === "review"
        ? `review due ${relTime(c.milestones[(c.status as { next: number }).next]!.deadline, now)}`
        : null;
  return (
    <Link className="p-card" href={`/p/${c.id}`}>
      <PhaseTag phase={phase} c={c} />
      <h2>
        <Untrusted text={titleOf(c)} />
      </h2>
      <p>{c.content?.summary ? <Untrusted text={c.content.summary} /> : "The creator wrote no summary."}</p>
      <TrancheBar campaign={c} small />
      <div className="meta">
        <span>
          <b className="num">{ada(c.raised)}</b> of {ada(c.goal)} · {percentRaised(c)}%
        </span>
        {when && <span>{when}</span>}
      </div>
    </Link>
  );
}
