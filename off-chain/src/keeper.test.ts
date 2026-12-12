import { pubKeyAddress, serializeAddressObj } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import type { CampaignDatum, PledgeDatum } from "./datum.js";
import { KEEPER_MARGIN_MS, planKeeper } from "./keeper.js";
import { DEFAULT_PLEDGE_DEPOSIT, isBatchable, MIN_PLEDGE_DEPOSIT } from "./tranche.js";

// Offline: which housekeeping is due, decided from chain state alone.
const ADDRESS = serializeAddressObj(pubKeyAddress("c1".repeat(28), "e1".repeat(28)), 0);
const MIN = 60_000;
const base: CampaignDatum = {
  campaignId: "",
  creator: { kind: "key", hash: "c1".repeat(28) },
  creatorAddress: ADDRESS,
  reviewer: { kind: "authorizer", credential: { kind: "key", hash: "d1".repeat(28) } },
  goal: 100_000_000n,
  deadline: 100 * MIN,
  milestones: [
    { bps: 4_000, deadline: 200 * MIN },
    { bps: 6_000, deadline: 300 * MIN },
  ],
  streamMs: MIN,
  feeBps: 100,
  feeAddress: ADDRESS,
  raised: 0n,
  released: 0n,
  pool: 0n,
  shares: 0n,
  status: { kind: "fundraising" },
};
const camp = (id: string, over: Partial<CampaignDatum> = {}) => ({ datum: { ...base, campaignId: id.repeat(28), ...over } });
const pledge = (id: string, batchable = true, amount = 10_000_000n) => ({
  datum: { campaignId: id.repeat(28), backer: base.creator, backerAddress: ADDRESS, amount } satisfies PledgeDatum,
  batchable,
});
const plan = (campaigns: { datum: CampaignDatum }[], pledges: ReturnType<typeof pledge>[], now: number, paused = false) =>
  planKeeper({ campaigns, pledges, now, minPledge: 5_000_000n, paused });

describe("planKeeper", () => {
  it("batches waiting pledges, the soonest deadline first", () => {
    const tasks = plan([camp("aa", { deadline: 90 * MIN }), camp("bb", { deadline: 50 * MIN })], [pledge("aa"), pledge("aa"), pledge("bb")], 10 * MIN);
    expect(tasks).toEqual([
      { kind: "batch", campaignId: "bb".repeat(28), orders: 1, deadline: 50 * MIN },
      { kind: "batch", campaignId: "aa".repeat(28), orders: 2, deadline: 90 * MIN },
    ]);
  });

  it("skips orders a batch would refuse, and every batch while paused or too near the deadline", () => {
    const c = [camp("aa")];
    expect(plan(c, [pledge("aa", false), pledge("aa", false)], 10 * MIN)).toEqual([]);
    expect(plan(c, [pledge("aa")], 10 * MIN, true)).toEqual([]);
    expect(plan(c, [pledge("aa")], 100 * MIN - KEEPER_MARGIN_MS)).toEqual([]);
  });

  it("finalizes after the deadline, with a margin for slot rounding", () => {
    expect(plan([camp("aa")], [], 100 * MIN + 1)).toEqual([]);
    expect(plan([camp("aa")], [pledge("aa")], 100 * MIN + KEEPER_MARGIN_MS + 1)).toEqual([{ kind: "finalize", campaignId: "aa".repeat(28) }]);
  });

  it("ends a review left past its date, and nothing else of an active or finished campaign", () => {
    const active = camp("aa", { status: { kind: "active", next: 1 } });
    expect(plan([active], [], 250 * MIN)).toEqual([]);
    expect(plan([active], [], 300 * MIN + KEEPER_MARGIN_MS + 1)).toEqual([{ kind: "end-late-review", campaignId: "aa".repeat(28), milestone: 1 }]);
    expect(plan([camp("bb", { status: { kind: "failed" } }), camp("cc", { status: { kind: "completed" } })], [], 1_000 * MIN)).toEqual([]);
  });

  it("puts batches before finalizations before late reviews", () => {
    const tasks = plan(
      [camp("aa", { status: { kind: "active", next: 0 } }), camp("bb", { deadline: 5 * MIN }), camp("cc", { deadline: 900 * MIN })],
      [pledge("cc")],
      250 * MIN,
    );
    expect(tasks.map((t) => t.kind)).toEqual(["batch", "finalize", "end-late-review"]);
  });
});

describe("isBatchable", () => {
  const order = (amount: bigint, lovelace: bigint, extra: { unit: string; quantity: string }[] = []) => ({
    datum: { campaignId: "aa".repeat(28), backer: base.creator, backerAddress: ADDRESS, amount } satisfies PledgeDatum,
    utxo: {
      input: { txHash: "00".repeat(32), outputIndex: 0 },
      output: { address: ADDRESS, amount: [{ unit: "lovelace", quantity: String(lovelace) }, ...extra] },
    },
  });
  const MIN = 5_000_000n;

  it("takes an honest order: the pledge plus its deposit, ADA only", () => {
    expect(isBatchable(order(10_000_000n, 10_000_000n + DEFAULT_PLEDGE_DEPOSIT), MIN)).toBe(true);
  });

  it("leaves out an order whose backer output would fall below the ledger's minimum ADA", () => {
    // lovelace == amount: the backer output would hold the shares and 0 ADA, and every batch would fail.
    expect(isBatchable(order(10_000_000n, 10_000_000n), MIN)).toBe(false);
    expect(isBatchable(order(10_000_000n, 10_000_000n + MIN_PLEDGE_DEPOSIT - 1n), MIN)).toBe(false);
  });

  it("leaves out orders below the minimum pledge or carrying other tokens", () => {
    expect(isBatchable(order(1_000_000n, 5_000_000n), MIN)).toBe(false);
    expect(isBatchable(order(10_000_000n, 12_000_000n, [{ unit: "ff".repeat(28) + "6a756e6b", quantity: "1" }]), MIN)).toBe(false);
  });
  describe("for a campaign raising a token", () => {
    const usd = { policyId: "5d".repeat(28), assetName: "7455534d" };
    const unit = usd.policyId + usd.assetName;
    const dollars = (n: bigint) => [{ unit, quantity: String(n) }];

    it("takes the pledge in the token with its deposit in ADA", () => {
      expect(isBatchable(order(10_000_000n, DEFAULT_PLEDGE_DEPOSIT, dollars(10_000_000n)), MIN, usd)).toBe(true);
    });

    it("leaves out an order that holds ADA where the token should be", () => {
      expect(isBatchable(order(10_000_000n, 10_000_000n + DEFAULT_PLEDGE_DEPOSIT), MIN, usd)).toBe(false);
      expect(isBatchable(order(10_000_000n, DEFAULT_PLEDGE_DEPOSIT, dollars(9_999_999n)), MIN, usd)).toBe(false);
    });

    it("leaves out an order with no deposit or with a third asset", () => {
      expect(isBatchable(order(10_000_000n, MIN_PLEDGE_DEPOSIT - 1n, dollars(10_000_000n)), MIN, usd)).toBe(false);
      const junk = { unit: "ff".repeat(28) + "6a756e6b", quantity: "1" };
      expect(isBatchable(order(10_000_000n, DEFAULT_PLEDGE_DEPOSIT, [...dollars(10_000_000n), junk]), MIN, usd)).toBe(false);
    });

    it("leaves out a token order for an ADA campaign", () => {
      expect(isBatchable(order(10_000_000n, DEFAULT_PLEDGE_DEPOSIT, dollars(10_000_000n)), MIN)).toBe(false);
    });
  });
});
