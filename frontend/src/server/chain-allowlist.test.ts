import { describe, expect, it } from "vitest";

import { allowedCall } from "./chain-allowlist";

const HASH = "a".repeat(64);

describe("the chain proxy allowlist", () => {
  it("takes the calls Mesh makes while building, as they arrive over JSON", () => {
    // Mesh calls fetchProtocolParameters() with no epoch; JSON sends [null].
    expect(allowedCall("fetchProtocolParameters", [])).toEqual([]);
    expect(allowedCall("fetchProtocolParameters", [null])).toEqual([]);
    expect(allowedCall("fetchProtocolParameters", [512])).toEqual([512]);
    expect(allowedCall("fetchUTxOs", [HASH, null])).toEqual([HASH]);
    expect(allowedCall("fetchAddressUTxOs", ["addr_test1qxyz"])).toEqual(["addr_test1qxyz"]);
    expect(allowedCall("evaluateTx", ["84a4"])).toEqual(["84a4"]);
    expect(allowedCall("get", ["blocks/latest"])).toEqual(["blocks/latest"]);
  });

  it("refuses anything else", () => {
    expect(allowedCall("fetchAddressTxs", ["addr_test1qxyz"])).toBeNull();
    expect(allowedCall("toString", [])).toBeNull();
    expect(allowedCall("constructor", [])).toBeNull();
    expect(allowedCall("get", ["accounts/stake_test1"])).toBeNull();
    expect(allowedCall("fetchUTxOs", ["not hex"])).toBeNull();
    expect(allowedCall("fetchProtocolParameters", [-1])).toBeNull();
    expect(allowedCall("submitTx", ["ab".repeat(40_000)])).toBeNull();
    expect(allowedCall("fetchAddressUTxOs", ["../../etc"])).toBeNull();
  });
});
