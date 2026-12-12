// Reviewer records from campaign histories. Pure: the server reads the
// histories from the chain (src/server/history.ts) and hands them here.
//
// Comparing consecutive states of one campaign tells what happened:
//   Active{k} -> Active{k+1} or Completed   milestone k approved
//   Active{k} -> Failed, before its date     milestone k rejected by the reviewer
//   Active{k} -> Failed, after its date      the review ran late; anyone ended it
import type { CampaignDatum } from "tranche-off-chain";

import type { ReviewerRecord, ReviewerView } from "./view";

/** One state of a campaign; datum null once its NFT was burned (closed). */
export type CampaignState = { time: number; datum: CampaignDatum | null };
export type CampaignHistory = { id: string; states: CampaignState[] };
/** One reviewer's record and the campaigns that named it. */
export type ReviewerTally = { key: string; record: ReviewerRecord; campaignIds: string[] };

export function reviewerKeyOf(d: CampaignDatum): string {
  return d.reviewer.kind === "committee" ? `committee:${d.reviewer.walletPolicy}` : `${d.reviewer.credential.kind}:${d.reviewer.credential.hash}`;
}

export function reviewerKeyOfView(r: ReviewerView): string {
  return r.kind === "committee" ? `committee:${r.policy}` : `${r.kind}:${r.hash}`;
}

export function reviewerKindOf(key: string): "committee" | "key" | "script" {
  const kind = key.slice(0, key.indexOf(":"));
  return kind === "committee" || kind === "script" ? kind : "key";
}

export function emptyRecord(): ReviewerRecord {
  return { projects: 0, selfReviewed: 0, approved: 0, rejected: 0, late: 0 };
}

/** Every reviewer named by these campaigns, live or closed, with what it did. */
export function tallyReviewers(histories: CampaignHistory[]): Map<string, ReviewerTally> {
  const board = new Map<string, ReviewerTally>();
  for (const { id, states } of histories) {
    const first = states.find((s) => s.datum)?.datum;
    if (!first) continue;
    const key = reviewerKeyOf(first);
    let tally = board.get(key);
    if (!tally) {
      tally = { key, record: emptyRecord(), campaignIds: [] };
      board.set(key, tally);
    }
    const record = tally.record;
    tally.campaignIds.push(id);
    record.projects += 1;
    if (first.reviewer.kind === "authorizer" && first.reviewer.credential.hash === first.creator.hash) record.selfReviewed += 1;
    for (let i = 1; i < states.length; i++) {
      const before = states[i - 1]!.datum;
      const after = states[i]!.datum;
      if (!before || !after || before.status.kind !== "active") continue;
      const k = before.status.next;
      if (after.status.kind === "completed" || (after.status.kind === "active" && after.status.next === k + 1)) {
        record.approved += 1;
      } else if (after.status.kind === "failed") {
        const due = before.milestones[k]?.deadline ?? 0;
        if (states[i]!.time > due) record.late += 1;
        else record.rejected += 1;
      }
    }
  }
  return board;
}

/** Most decisions first (approved, rejected or missed), then most projects. */
export function rankReviewers(tallies: Iterable<ReviewerTally>): ReviewerTally[] {
  const decisions = (t: ReviewerTally) => t.record.approved + t.record.rejected + t.record.late;
  return [...tallies].sort((a, b) => decisions(b) - decisions(a) || b.record.projects - a.record.projects || a.key.localeCompare(b.key));
}
