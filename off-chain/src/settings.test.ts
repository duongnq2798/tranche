import { mConStr0, pubKeyAddress, serializeAddressObj, serializeData } from "@meshsdk/core";
import { settingsDatumToData } from "@contracts-library/meshjs";
import { describe, expect, it } from "vitest";

import type { TrancheParams } from "./datum.js";
import {
  assertParams,
  decodeSettings,
  settingsValueData,
  type SettingsDeployment,
  settingsRefFor,
} from "./settings.js";

// Offline: Settings script derivation and datum encoding are pure.
const DEPLOYMENT: SettingsDeployment = {
  seedUtxo: {
    txHash: "0000000000000000000000000000000000000000000000000000000000000000",
    outputIndex: 0,
  },
  authKeyHash: "00000000000000000000000000000000000000000000000000000000",
  applyDelay: 0,
};

const FEE_ADDRESS = serializeAddressObj(pubKeyAddress("c1".repeat(28), "e1".repeat(28)), 0);

const PARAMS: TrancheParams = {
  paused: false,
  feeBps: 100,
  feeAddress: FEE_ADDRESS,
  maxMilestones: 10,
  minPledge: 5_000_000n,
};

describe("ProtocolSettings off-chain", () => {
  it("derives the settings NFT and address from a deployment", () => {
    const ref = settingsRefFor(DEPLOYMENT, 0);
    expect(ref.policyId).toMatch(/^[0-9a-f]{56}$/);
    expect(ref.tokenName).toBe("73657474696e6773"); // "settings"
    expect(ref.address.startsWith("addr_test")).toBe(true);
  });

  it("binds the instance to its seed UTxO", () => {
    const other = { ...DEPLOYMENT, seedUtxo: { ...DEPLOYMENT.seedUtxo, outputIndex: 1 } };
    expect(settingsRefFor(other, 0).policyId).not.toBe(settingsRefFor(DEPLOYMENT, 0).policyId);
  });

  it("round-trips the protocol parameters and a pending change", () => {
    const next = { ...PARAMS, paused: true, feeBps: 250 };
    const cbor = serializeData(
      settingsDatumToData({
        current: settingsValueData(PARAMS),
        next: settingsValueData(next),
        nextApply: 1_700_000_000_000,
      }),
      "Mesh",
    );
    expect(decodeSettings(cbor, 0).state).toEqual({
      params: PARAMS,
      pending: { params: next, applyAfter: 1_700_000_000_000 },
    });
  });

  it("decodes a datum with no pending proposal", () => {
    const cbor = serializeData(
      settingsDatumToData({ current: settingsValueData(PARAMS), next: null, nextApply: null }),
      "Mesh",
    );
    expect(decodeSettings(cbor, 0).state).toEqual({ params: PARAMS, pending: null });
  });

  it("rejects a value that is not a TrancheSettings record", () => {
    const cbor = serializeData(
      settingsDatumToData({ current: mConStr0([5]), next: null, nextApply: null }),
      "Mesh",
    );
    expect(() => decodeSettings(cbor, 0)).toThrow();
  });

  it("refuses a fee above the on-chain 5% cap", () => {
    expect(() => assertParams({ ...PARAMS, feeBps: 501 })).toThrow(/feeBps/);
    expect(() => assertParams({ ...PARAMS, feeBps: 500 })).not.toThrow();
  });
});
