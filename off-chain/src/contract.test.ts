import { pubKeyAddress, serializeAddressObj, serializeData } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { getTrancheValidator, hasBundledBlueprint, type SettingsRef } from "./contract.js";
import {
  ADA,
  assertLaunchTerms,
  currencyOfUnit,
  type CampaignDatum,
  campaignDatumToData,
  campaignIdOf,
  decodeTrancheDatum,
  nftName,
  pledgeDatumToData,
  refundFor,
  shareName,
  trancheFor,
} from "./datum.js";
import { settingsRefFor } from "./settings.js";
import { trancheScript } from "./tranche.js";

// Offline: encoding, the release and refund arithmetic, and script derivation
// are pure. The derivation tests run once the on-chain blueprint is bundled.
const bundled = hasBundledBlueprint();

const TX = "aa".repeat(32);
const ADDRESS = serializeAddressObj(pubKeyAddress("c1".repeat(28), "e1".repeat(28)), 0);
const KEY = "c1".repeat(28);

const campaign: CampaignDatum = {
  campaignId: campaignIdOf({ txHash: TX, outputIndex: 3 }),
  creator: { kind: "key", hash: KEY },
  creatorAddress: ADDRESS,
  reviewer: { kind: "authorizer", credential: { kind: "key", hash: "d1".repeat(28) } },
  currency: ADA,
  goal: 100_000_000n,
  deadline: 1_000_000,
  milestones: [
    { bps: 4_000, deadline: 2_000_000 },
    { bps: 6_000, deadline: 3_000_000 },
  ],
  streamMs: 100_000,
  feeBps: 200,
  feeAddress: ADDRESS,
  raised: 0n,
  released: 0n,
  pool: 0n,
  shares: 0n,
  status: { kind: "fundraising" },
};

function settingsRef(outputIndex: number): SettingsRef {
  return settingsRefFor(
    {
      seedUtxo: { txHash: "00".repeat(32), outputIndex },
      authKeyHash: "00".repeat(28),
      applyDelay: 0,
    },
    0,
  );
}

describe("identifiers", () => {
  it("takes 26 bytes of the seed tx id and a 2-byte output index", () => {
    expect(campaign.campaignId).toBe("aa".repeat(26) + "0003");
    expect(campaign.campaignId).toHaveLength(56);
    expect(campaignIdOf({ txHash: TX, outputIndex: 258 }).endsWith("0102")).toBe(true);
  });

  it("prefixes NFT and share names with 'c' and 's'", () => {
    expect(nftName(campaign.campaignId).startsWith("63")).toBe(true);
    expect(shareName(campaign.campaignId).startsWith("73")).toBe(true);
  });
});

describe("datums", () => {
  it("round-trips a campaign through CBOR", () => {
    const active: CampaignDatum = {
      ...campaign,
      raised: 123_456_789n,
      pool: 100n,
      shares: 123_456_789n,
      status: { kind: "active", next: 1 },
      reviewer: { kind: "committee", walletPolicy: "3b".repeat(28), walletTokenName: "abcd" },
    };
    const cbor = serializeData(campaignDatumToData(active), "Mesh");
    expect(decodeTrancheDatum(cbor, 0)).toEqual({ kind: "campaign", campaign: active });
  });

  it("round-trips a campaign that raises a token", () => {
    const usd: CampaignDatum = { ...campaign, currency: { policyId: "5d".repeat(28), assetName: "7455534d" } };
    const cbor = serializeData(campaignDatumToData(usd), "Mesh");
    expect(decodeTrancheDatum(cbor, 0)).toEqual({ kind: "campaign", campaign: usd });
  });

  it("reads a campaign launched before currencies existed as an ADA campaign", () => {
    // The old layout: the same record without the two currency fields.
    const full = campaignDatumToData(campaign) as { alternative: number; fields: { alternative: number; fields: unknown[] }[] };
    const record = full.fields[0]!;
    const legacy = { ...full, fields: [{ ...record, fields: [...record.fields.slice(0, 4), ...record.fields.slice(6)] }] };
    const cbor = serializeData(legacy as never, "Mesh");
    expect(decodeTrancheDatum(cbor, 0)).toEqual({ kind: "campaign", campaign });
  });

  it("names a currency by its asset unit", () => {
    expect(currencyOfUnit("lovelace")).toEqual(ADA);
    expect(currencyOfUnit("5d".repeat(28) + "7455534d")).toEqual({ policyId: "5d".repeat(28), assetName: "7455534d" });
    expect(() => currencyOfUnit("not-a-unit")).toThrow();
  });

  it("round-trips a pledge order through CBOR", () => {
    const pledge = {
      campaignId: campaign.campaignId,
      backer: { kind: "key" as const, hash: KEY },
      backerAddress: ADDRESS,
      amount: 30_000_000n,
    };
    const cbor = serializeData(pledgeDatumToData(pledge), "Mesh");
    expect(decodeTrancheDatum(cbor, 0)).toEqual({ kind: "pledge", pledge });
  });
});

describe("release and refund arithmetic", () => {
  const funded = { ...campaign, raised: 100_000_003n, pool: 100_000_003n, shares: 100_000_003n };

  it("releases each milestone's share, less the fee", () => {
    const t = trancheFor({ ...funded, status: { kind: "active", next: 0 } }, 200);
    expect(t.cumulative).toBe(40_000_001n);
    expect(t.tranche).toBe(40_000_001n);
    expect(t.fee).toBe(800_000n);
    expect(t.vested).toBe(39_200_001n);
    expect(t.last).toBe(false);
  });

  it("releases exactly what is left at the last milestone", () => {
    const t = trancheFor(
      { ...funded, released: 40_000_001n, status: { kind: "active", next: 1 } },
      0,
    );
    expect(t.tranche).toBe(60_000_002n);
    expect(t.last).toBe(true);
  });

  it("refunds pro rata and lets the last holder sweep the pool", () => {
    const failed = { ...funded, pool: 60_000_000n, shares: 100_000_000n };
    expect(refundFor(failed, 25_000_000n)).toBe(15_000_000n);
    expect(refundFor({ ...failed, pool: 7n, shares: 3n }, 3n)).toBe(7n);
    expect(() => refundFor(failed, 100_000_001n)).toThrow();
  });
});

describe("launch terms", () => {
  it("accepts well-formed terms", () => {
    expect(() => assertLaunchTerms(campaign, 5)).not.toThrow();
  });

  it.each([
    ["shares not summing to 100%", { milestones: [{ bps: 5_000, deadline: 2_000_000 }] }],
    ["a milestone before the deadline", { milestones: [{ bps: 10_000, deadline: 1_000_000 }] }],
    ["no milestones", { milestones: [] }],
    ["a zero goal", { goal: 0n }],
    ["a review date over a year after the previous one", { milestones: [{ bps: 10_000, deadline: 1_000_000 + 367 * 86_400_000 }] }],
    [
      "a milestone worth under 10 ADA of the goal",
      {
        milestones: [
          { bps: 500, deadline: 2_000_000 },
          { bps: 9_500, deadline: 3_000_000 },
        ],
      },
    ],
  ])("rejects %s", (_, change) => {
    expect(() => assertLaunchTerms({ ...campaign, ...change }, 5)).toThrow();
  });

  it("enforces the Settings milestone limit", () => {
    expect(() => assertLaunchTerms(campaign, 1)).toThrow(/at most 1/);
  });
});

describe.runIf(bundled)("script derivation", () => {
  it("bundles the Tranche multivalidator", () => {
    expect(getTrancheValidator().length).toBeGreaterThan(0);
  });

  it("parameterises the script by the library linear vesting hash", () => {
    const { vestingHash, policyId } = trancheScript(settingsRef(0));
    expect(vestingHash).toBe("22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1");
    expect(policyId).toMatch(/^[0-9a-f]{56}$/);
  });

  it("binds the policy to the Settings instance", () => {
    expect(trancheScript(settingsRef(0)).policyId).not.toBe(trancheScript(settingsRef(1)).policyId);
  });
});
