import Link from "next/link";

import { type CampaignView, money, percentRaised, phaseOf, relTime, titleOf } from "@/lib/view";

import { coverFor } from "@/lib/covers";

import { PhaseTag, TrancheBar, Untrusted } from "./bits";
import { Cover } from "./Cover";

export function CampaignCard({ c, now, example = false }: { c: CampaignView; now: number; example?: boolean }) {
  const phase = phaseOf(c, now);
  const when =
    phase === "collecting"
      ? `closes ${relTime(c.deadline, now)}`
      : phase === "review"
        ? `review due ${relTime(c.milestones[(c.status as { next: number }).next]!.deadline, now)}`
        : null;
  return (
    <Link className="p-card" href={`/p/${c.id}`}>
      <div className="p-cover">
        <Cover name={coverFor(c)} />
      </div>
      <div className="p-tags">
        <PhaseTag phase={phase} c={c} />
        {example && <span className="state">Example</span>}
      </div>
      <h2>
        <Untrusted text={titleOf(c)} />
      </h2>
      <p>{c.content?.summary ? <Untrusted text={c.content.summary} /> : "The creator wrote no summary."}</p>
      <TrancheBar campaign={c} small />
      <div className="meta">
        <span>
          <b className="num">{money(c, c.raised)}</b> of {money(c, c.goal)} · {percentRaised(c)}%
        </span>
        {when && <span>{when}</span>}
      </div>
    </Link>
  );
}
