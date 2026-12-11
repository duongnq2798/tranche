import { serializeData } from "@meshsdk/core";
import { settingsDatumToData, walletConfigToData } from "@contracts-library/meshjs";
import { describe, expect, it } from "vitest";

import { Committee, COMMITTEE_TOKEN_NAME, type CommitteeDeployment, committeeScripts } from "./committee.js";
import { decodeCommitteeConfig } from "./datum.js";

// Offline: script derivation, the config decoder and the vote's threshold check.
const A = "a1".repeat(28);
const B = "b2".repeat(28);
const C = "c3".repeat(28);
const DEPLOYMENT: CommitteeDeployment = {
  settingsSeed: { txHash: "11".repeat(32), outputIndex: 0 },
  walletSeed: { txHash: "22".repeat(32), outputIndex: 1 },
  adminKeyHash: A,
  frozen: true,
  applyDelay: 86_400_000,
  members: [A, B, C],
  threshold: 2,
};

const settingsCbor = (members: string[], threshold: number) =>
  serializeData(
    settingsDatumToData({ current: walletConfigToData({ members, threshold }), next: null, nextApply: null }),
  );

describe("review committee", () => {
  it("derives stable scripts, and the reviewer a campaign stores", () => {
    const s = committeeScripts(DEPLOYMENT, 0);
    expect(committeeScripts(DEPLOYMENT, 0)).toEqual(s);
    expect(s.reviewer).toEqual({ kind: "committee", walletPolicy: s.walletPolicy, walletTokenName: COMMITTEE_TOKEN_NAME });
    expect(s.walletAddress.startsWith("addr_test1")).toBe(true);
  });

  it("gives a frozen committee different scripts from one whose members can change", () => {
    const frozen = committeeScripts(DEPLOYMENT, 0);
    const open = committeeScripts({ ...DEPLOYMENT, frozen: false }, 0);
    expect(open.settingsPolicy).not.toBe(frozen.settingsPolicy);
    expect(open.walletPolicy).not.toBe(frozen.walletPolicy);
  });

  it("reads members and threshold back from a Settings datum", () => {
    expect(decodeCommitteeConfig(settingsCbor([A, B, C], 2))).toEqual({ members: [A, B, C], threshold: 2 });
    // Not a committee config: a threshold above the member count, or other data.
    expect(decodeCommitteeConfig(settingsCbor([A], 2))).toBeUndefined();
    expect(decodeCommitteeConfig(serializeData(42))).toBeUndefined();
  });

  it("refuses a vote with fewer member signatures than the threshold", async () => {
    const provider = { fetchAddressUTxOs: async () => [] } as never;
    const committee = new Committee({ provider, network: "preprod", deployment: DEPLOYMENT });
    await expect(committee.voteParts([A])).rejects.toThrow(/needs 2 of its 3 members; 1 given/);
    // A non-member and a repeated member do not count.
    await expect(committee.voteParts([A, A, "d4".repeat(28)])).rejects.toThrow(/1 given/);
  });
});

// Real preprod transactions (src/fixtures/votes.json): the 2-of-3 committee's
// approval of milestone 1, the keeper's batch, and a plain payment.
describe("reviewVoteTx", async () => {
  const { readFileSync } = await import("node:fs");
  const { reviewVoteTx } = await import("./committee.js");
  type Fixture = { tranchePolicy: string; txs: Record<string, string>; utxos: Record<string, unknown> };
  const fx = JSON.parse(readFileSync(new URL("./fixtures/votes.json", import.meta.url), "utf8")) as Fixture;
  const provider = {
    fetchUTxOs: async (h: string, i?: number) => [fx.utxos[`${h}#${i}`]].filter(Boolean),
  } as never;
  const APPROVE = "f041939d3e380fb9bdedfca364353d2399ec87acecd0376255cab79005fcdff8";
  const BATCH = "22abc58286d2a0cebd091dfa508376b9fd6979cf93eb745be3044cf897c97a95";
  const PAYMENT = "9e4a64318e26df3516651871a11a47cf5d7929bc58b25ff325c8014d321aef4f";
  const WALLET = "abe52cd1609e7659b4e3f07f596feb53e76cb4bcf8c753b028e87ab2";
  const PAYER = "53770edd23274178779335dd150ae9e956524b0fcd0dc969fa1c5f1d";
  const MEMBER2 = "09dedc79f37f847aff1b162d18e4674838e770c6c6be7a0ad90eddf6";
  const check = (tx: string, signer: string, walletPolicy = WALLET) =>
    reviewVoteTx({ cbor: fx.txs[tx]!, provider, networkId: 0, tranchePolicy: fx.tranchePolicy, walletPolicy, signer });

  it("reads the real decision, campaign and milestone of an honest vote", async () => {
    const v = await check(APPROVE, MEMBER2);
    expect(v.problems).toEqual([]);
    expect(v).toMatchObject({ decision: "approve", milestone: 1, signerCost: 0n });
    expect(v.campaignId).toBe("5e6f0844f0417df83081ba3f43fed5a85516194d6d212e6595df0002");
  });

  it("lets the paying member pay the fee and a minimum-ADA top-up, and says how much", async () => {
    const v = await check(APPROVE, PAYER);
    expect(v.problems).toEqual([]);
    expect(v.signerCost).toBeGreaterThan(0n);
  });

  it("refuses a vote for another committee", async () => {
    const v = await check(APPROVE, MEMBER2, "ff".repeat(28));
    expect(v.problems.join(" ")).toMatch(/committee's wallet exactly once/);
    expect(v.problems.join(" ")).toMatch(/not the reviewer/);
  });

  it("refuses a transaction that is not a committee decision", async () => {
    const v = await check(BATCH, MEMBER2);
    expect(v.decision).toBeUndefined();
    expect(v.problems.join(" ")).toMatch(/committee's wallet exactly once/);
  });

  it("refuses a transaction that spends the signer's own coins", async () => {
    const { getTransactionInputs } = await import("@meshsdk/core-cst");
    const { deserializeAddress } = await import("@meshsdk/core");
    const [first] = getTransactionInputs(fx.txs[PAYMENT]!);
    const owner = deserializeAddress((fx.utxos[`${first!.txHash}#${first!.outputIndex}`] as { output: { address: string } }).output.address).pubKeyHash;
    const v = await check(PAYMENT, owner);
    expect(v.problems.join(" ")).toMatch(/lovelace of your own/);
    expect(v.problems.join(" ")).toMatch(/exactly one Tranche campaign/);
  });
});
