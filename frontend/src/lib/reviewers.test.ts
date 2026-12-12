import { describe, expect, it } from "vitest";
import type { CampaignDatum } from "tranche-off-chain";

import { rankReviewers, reviewerKindOf, tallyReviewers } from "./reviewers";

const ALICE = "a".repeat(56);
const BOB = "b".repeat(56);
const CREATOR = "c".repeat(56);
const POLICY = "d".repeat(56);

// Only the fields the tally reads.
const datum = (reviewer: unknown, status: CampaignDatum["status"], creator = CREATOR) =>
  ({
    creator: { kind: "key", hash: creator },
    reviewer,
    status,
    milestones: [
      { bps: 5000, deadline: 1_000 },
      { bps: 5000, deadline: 2_000 },
    ],
  }) as unknown as CampaignDatum;
const key = (hash: string) => ({ kind: "authorizer", credential: { kind: "key", hash } });
const committee = { kind: "committee", walletPolicy: POLICY, walletTokenName: "00" };

describe("tallyReviewers: what each reviewer did, from campaign histories", () => {
  it("counts approvals, rejections before the date, and missed reviews after it", () => {
    const board = tallyReviewers([
      {
        id: "p1",
        states: [
          { time: 0, datum: datum(key(ALICE), { kind: "fundraising" }) },
          { time: 10, datum: datum(key(ALICE), { kind: "active", next: 0 }) },
          { time: 500, datum: datum(key(ALICE), { kind: "active", next: 1 }) }, // approved
          { time: 1_500, datum: datum(key(ALICE), { kind: "completed" }) }, // approved
        ],
      },
      {
        id: "p2",
        states: [
          { time: 10, datum: datum(key(ALICE), { kind: "active", next: 0 }) },
          { time: 900, datum: datum(key(ALICE), { kind: "failed" }) }, // rejected in time
          { time: 950, datum: null }, // closed: the NFT was burned
        ],
      },
      {
        id: "p3",
        states: [
          { time: 10, datum: datum(key(BOB), { kind: "active", next: 0 }) },
          { time: 1_001, datum: datum(key(BOB), { kind: "failed" }) }, // the review ran late
        ],
      },
    ]);
    expect(board.get(`key:${ALICE}`)).toEqual({
      key: `key:${ALICE}`,
      record: { projects: 2, selfReviewed: 0, approved: 2, rejected: 1, late: 0 },
      campaignIds: ["p1", "p2"],
    });
    expect(board.get(`key:${BOB}`)?.record).toEqual({ projects: 1, selfReviewed: 0, approved: 0, rejected: 0, late: 1 });
  });

  it("flags a creator reviewing their own project, and keys committees by wallet", () => {
    const board = tallyReviewers([
      { id: "own", states: [{ time: 0, datum: datum(key(CREATOR), { kind: "fundraising" }) }] },
      { id: "panel", states: [{ time: 0, datum: datum(committee, { kind: "fundraising" }) }] },
    ]);
    expect(board.get(`key:${CREATOR}`)?.record.selfReviewed).toBe(1);
    expect(board.get(`committee:${POLICY}`)?.record).toEqual({ projects: 1, selfReviewed: 0, approved: 0, rejected: 0, late: 0 });
  });

  it("skips a history with no readable campaign datum", () => {
    expect(tallyReviewers([{ id: "junk", states: [{ time: 0, datum: null }] }]).size).toBe(0);
  });
});

describe("rankReviewers", () => {
  it("puts reviewers with more decisions first, then more projects", () => {
    const r = (key: string, projects: number, approved: number, rejected = 0, late = 0) => ({
      key,
      record: { projects, selfReviewed: 0, approved, rejected, late },
      campaignIds: [],
    });
    const ranked = rankReviewers([r("quiet", 3, 0), r("busy", 1, 2, 1), r("late", 2, 0, 0, 1)]);
    expect(ranked.map((t) => t.key)).toEqual(["busy", "late", "quiet"]);
  });
});

describe("reviewerKindOf", () => {
  it("reads the kind from the key", () => {
    expect(reviewerKindOf(`committee:${POLICY}`)).toBe("committee");
    expect(reviewerKindOf(`key:${ALICE}`)).toBe("key");
    expect(reviewerKindOf(`script:${ALICE}`)).toBe("script");
  });
});
