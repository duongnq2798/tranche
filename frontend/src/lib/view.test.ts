import { describe, expect, it } from "vitest";

import { ADA_VIEW, ada, approvedCount, type CampaignView, currencyView, durationOf, money, parseAda, tickerOf, phaseOf, refundOf, segmentsOf, selfReviewed, splitPledge } from "./view";

const base: CampaignView = {
  id: "ab".repeat(28),
  creatorAddress: "addr_test1...",
  creatorKey: "cd".repeat(28),
  reviewer: { kind: "key", hash: "ef".repeat(28) },
  currency: { unit: "lovelace", ticker: "ADA" },
  goal: "10000000000",
  raised: "6200000000",
  released: "0",
  pool: "6200000000",
  shares: "6200000000",
  deadline: 1_000,
  streamMs: 30 * 86_400_000,
  feeBps: 100,
  milestones: [
    { bps: 3000, deadline: 2_000 },
    { bps: 3000, deadline: 3_000 },
    { bps: 4000, deadline: 4_000 },
  ],
  status: { kind: "fundraising" },
  content: null,
  utxo: { txHash: "00".repeat(32), outputIndex: 0 },
  launchTx: null,
  pending: { count: 0, lovelace: "0" },
};

describe("amounts", () => {
  it("formats lovelace as ADA", () => {
    expect(ada(100_000_000n)).toBe("100 ADA");
    expect(ada("1234500000")).toBe("1,234.5 ADA");
    expect(ada(1n, { digits: 6 })).toBe("0.000001 ADA");
    expect(ada(999_999n)).toBe("1 ADA");
  });

  it("parses what a person types", () => {
    expect(parseAda("100")).toBe(100_000_000n);
    expect(parseAda("1,000.25")).toBe(1_000_250_000n);
    expect(parseAda("0.0000001")).toBeNull();
    expect(parseAda("abc")).toBeNull();
    expect(parseAda("")).toBeNull();
  });
});

describe("the tranche bar", () => {
  it("fills in order while collecting", () => {
    const s = segmentsOf(base);
    expect(s.map((x) => x.state)).toEqual(["collecting", "collecting", "collecting"]);
    expect(s[0]!.fill).toBe(1);
    expect(s[1]!.fill).toBe(1);
    expect(s[2]!.fill).toBeCloseTo(0.05);
  });

  it("marks paid, next and locked slices while active", () => {
    const c = { ...base, status: { kind: "active", next: 1 } as const, released: "1860000000" };
    expect(segmentsOf(c).map((x) => x.state)).toEqual(["paid", "next", "locked"]);
  });

  it("sends the unpaid slices back when a campaign fails after a payout", () => {
    const c = { ...base, raised: "10000000000", released: "6000000000", status: { kind: "failed" } as const };
    expect(approvedCount(c)).toBe(2);
    expect(segmentsOf(c).map((x) => x.state)).toEqual(["paid", "paid", "back"]);
  });

  it("sends everything back when the goal was missed", () => {
    const c = { ...base, status: { kind: "failed" } as const };
    expect(segmentsOf(c).map((x) => x.state)).toEqual(["back", "back", "back"]);
  });
});

describe("phases and money", () => {
  it("reads the phase from status and time", () => {
    expect(phaseOf(base, 500)).toBe("collecting");
    expect(phaseOf(base, 1_500)).toBe("settling");
    const active = { ...base, status: { kind: "active", next: 0 } as const };
    expect(phaseOf(active, 1_500)).toBe("review");
    expect(phaseOf(active, 2_500)).toBe("overdue");
  });

  it("splits a pledge the way the validator releases it", () => {
    expect(splitPledge(base, 100_000_000n)).toEqual([30_000_000n, 30_000_000n, 40_000_000n]);
    const parts = splitPledge(base, 7n);
    expect(parts.reduce((a, b) => a + b, 0n)).toBe(7n);
  });

  it("pays a refund pro rata, and the whole pool to the last holder", () => {
    const c = { ...base, pool: "4000000000", shares: "10000000000" };
    expect(refundOf(c, 100_000_000n)).toBe(40_000_000n);
    expect(refundOf(c, 10_000_000_000n)).toBe(4_000_000_000n);
  });

  it("flags a creator who reviews their own milestones", () => {
    const reviewer = { kind: "key" as const, hash: "aa" };
    expect(selfReviewed({ creatorKey: "aa", reviewer })).toBe(true);
    expect(selfReviewed({ creatorKey: "bb", reviewer })).toBe(false);
    expect(selfReviewed({ creatorKey: "aa", reviewer: { kind: "committee", policy: "aa", tokenName: "636f6d6d6974746565" } })).toBe(false);
  });

  it("says how long a payout streams, in a unit a person reads", () => {
    expect(durationOf(30 * 86_400_000)).toBe("30 days");
    expect(durationOf(86_400_000)).toBe("1 day");
    expect(durationOf(6 * 3_600_000)).toBe("6 hours");
    expect(durationOf(3 * 60_000)).toBe("3 minutes");
    expect(durationOf(1_000)).toBe("1 minute");
  });
});

describe("currencies", () => {
  it("names a token by its asset name, without a CIP-67 label", () => {
    expect(tickerOf("7455534d")).toBe("tUSM");
    expect(tickerOf("0014df105553444d")).toBe("USDM");
    expect(tickerOf("00ff")).toBe("tokens");
  });

  it("formats an amount in the campaign's own currency", () => {
    const usd = { currency: currencyView({ policyId: "5d".repeat(28), assetName: "0014df10745553444d" }) };
    expect(usd.currency).toEqual({ unit: "5d".repeat(28) + "0014df10745553444d", ticker: "tUSDM" });
    expect(money(usd, 1_250_500_000n)).toBe("1,250.5 tUSDM");
    expect(money({ currency: ADA_VIEW }, "2000000")).toBe("2 ADA");
    expect(currencyView({ policyId: "", assetName: "" })).toBe(ADA_VIEW);
  });
});
