import type { CampaignDatum } from "tranche-off-chain";

/**
 * Only the reviewer can approve, or reject before a milestone's review date.
 * Return the transaction of such a decision when it is the campaign's latest
 * move, judged from the two states on either side of it. Anyone can finalize,
 * end a late review or refund, so a note on those is never the reviewer's.
 */
export function decisionOf(
  before: { datum: CampaignDatum | null } | undefined,
  after: { txHash: string; time: number; datum: CampaignDatum | null } | undefined,
): string | null {
  const b = before?.datum;
  const a = after?.datum;
  if (!b || !a || b.status.kind !== "active") return null;
  const k = b.status.next;
  if (a.status.kind === "completed" || (a.status.kind === "active" && a.status.next === k + 1)) return after!.txHash;
  const due = b.milestones[k]?.deadline;
  if (a.status.kind === "failed" && due !== undefined && after!.time <= due) return after!.txHash;
  return null;
}
