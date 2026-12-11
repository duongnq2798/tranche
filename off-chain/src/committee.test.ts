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
