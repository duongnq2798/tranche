// A browser wallet can lag the chain by minutes for a transaction someone
// else sent it: the keeper's batch pays a backer's share tokens, and Lace
// was seen to leave that output out of getUtxos for about two minutes.
// Share balances must count what the chain already shows.
import { pubKeyAddress, serializeAddressObj, type UTxO } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { settingsRefFor } from "./settings.js";
import { TrancheContract } from "./tranche.js";

const ME = serializeAddressObj(pubKeyAddress("11".repeat(28), "22".repeat(28)), 0);
const CAMPAIGN = "aa".repeat(26) + "0001";

function contract(onChain: UTxO[], inWallet: UTxO[] = []) {
  const settings = settingsRefFor({ seedUtxo: { txHash: "00".repeat(32), outputIndex: 0 }, authKeyHash: "00".repeat(28), applyDelay: 0 }, 0);
  const provider = {
    fetchAddressUTxOs: async (address: string) => (address === ME ? onChain : []),
  };
  const wallet = {
    getChangeAddress: async () => ME,
    getUtxos: async () => inWallet,
    getNetworkId: async () => 0,
  };
  return new TrancheContract({ provider: provider as never, network: "preprod", wallet: wallet as never, settings });
}

function utxo(k: TrancheContract, txHash: string, shares: bigint): UTxO {
  return {
    input: { txHash, outputIndex: 1 },
    output: {
      address: ME,
      amount: [
        { unit: "lovelace", quantity: "2000000" },
        { unit: k.shareUnit(CAMPAIGN), quantity: shares.toString() },
      ],
    },
  };
}

describe("share balances", () => {
  it("count shares the chain shows before the wallet does", async () => {
    const probe = contract([]);
    const k = contract([utxo(probe, "ab".repeat(32), 5_000_000n)]);
    expect(await k.shareBalance(CAMPAIGN)).toBe(5_000_000n);
  });

  it("count an output once when the wallet and the chain both show it", async () => {
    const probe = contract([]);
    const same = utxo(probe, "cd".repeat(32), 7n);
    const k = contract([same], [same]);
    expect(await k.shareBalance(CAMPAIGN)).toBe(7n);
    expect((await k.shareBalances([CAMPAIGN])).get(CAMPAIGN)).toBe(7n);
  });

  it("drop an output the wallet still shows after the chain saw it spent", async () => {
    // Seen on preprod: a launch spent the output holding 10 shares and put
    // them in its change. Lace still listed the spent output, so a merge
    // counted the shares twice (25 instead of 15).
    const probe = contract([]);
    const kept = utxo(probe, "01".repeat(32), 5n);
    const spent = utxo(probe, "02".repeat(32), 10n);
    const change = utxo(probe, "03".repeat(32), 10n);
    const k = contract([kept, change], [kept, spent]);
    expect(await k.shareBalance(CAMPAIGN)).toBe(15n);
  });

  it("keep the wallet's outputs at its other addresses", async () => {
    const probe = contract([]);
    const other = serializeAddressObj(pubKeyAddress("33".repeat(28), "22".repeat(28)), 0);
    const elsewhere = { ...utxo(probe, "04".repeat(32), 4n) };
    elsewhere.output = { ...elsewhere.output, address: other };
    const k = contract([utxo(probe, "05".repeat(32), 6n)], [elsewhere]);
    expect(await k.shareBalance(CAMPAIGN)).toBe(10n);
  });

  it("fall back to the wallet when the chain cannot be read", async () => {
    const probe = contract([]);
    const k = contract([], [utxo(probe, "ef".repeat(32), 3n)]);
    (k as unknown as { provider: { fetchAddressUTxOs: () => Promise<never> } }).provider.fetchAddressUTxOs = async () => {
      throw new Error("provider down");
    };
    expect(await k.shareBalance(CAMPAIGN)).toBe(3n);
  });
});
