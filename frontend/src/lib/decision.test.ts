import { describe, expect, it } from "vitest";
import type { CampaignDatum } from "tranche-off-chain";

import { decisionOf } from "./decision";

// Only fields decisionOf reads; the rest is irrelevant here.
const at = (status: CampaignDatum["status"]) =>
  ({ status, milestones: [{ bps: 5000, deadline: 1_000 }, { bps: 5000, deadline: 2_000 }] }) as unknown as CampaignDatum;
const after = (status: CampaignDatum["status"], time: number) => ({ txHash: "tx", time, datum: at(status) });

describe("decisionOf: whose words a note on the last move can be", () => {
  it("an approval is the reviewer's", () => {
    expect(decisionOf({ datum: at({ kind: "active", next: 0 }) }, after({ kind: "active", next: 1 }, 500))).toBe("tx");
    expect(decisionOf({ datum: at({ kind: "active", next: 1 }) }, after({ kind: "completed" }, 1_500))).toBe("tx");
  });

  it("a rejection before the review date is the reviewer's", () => {
    expect(decisionOf({ datum: at({ kind: "active", next: 0 }) }, after({ kind: "failed" }, 900))).toBe("tx");
  });

  it("ending a late review, a finalize and a refund are anyone's, so their notes are not shown", () => {
    expect(decisionOf({ datum: at({ kind: "active", next: 0 }) }, after({ kind: "failed" }, 1_001))).toBeNull();
    expect(decisionOf({ datum: at({ kind: "fundraising" }) }, after({ kind: "active", next: 0 }, 500))).toBeNull();
    expect(decisionOf({ datum: at({ kind: "failed" }) }, after({ kind: "failed" }, 500))).toBeNull();
    expect(decisionOf(undefined, after({ kind: "active", next: 1 }, 500))).toBeNull();
  });
});
