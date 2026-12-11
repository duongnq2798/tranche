// Server only. The keeper's wallet and one round of housekeeping.
import { MeshWallet } from "@meshsdk/core";
import { type KeeperResult, runKeeper as runRound, TrancheContract } from "tranche-off-chain";

import { deployment } from "./campaigns";
import { chain, NETWORK_ID } from "./provider";

export type KeeperOutcome =
  | { ok: true; address: string; results: { task: KeeperResult["task"]; txHash?: string; error?: string }[] }
  | { ok: false; error: string };

let contract: Promise<{ tranche: TrancheContract; address: string }> | undefined;

function keeperContract() {
  contract ??= (async () => {
    const words = (process.env.KEEPER_MNEMONIC ?? "").trim().split(/\s+/).filter(Boolean);
    if (words.length < 12) throw new Error("The keeper is off: KEEPER_MNEMONIC is not set.");
    const setup = chain();
    if (!setup.ok) throw new Error(setup.reason);
    const dep = deployment();
    if (!dep) throw new Error(`Tranche is not deployed on ${setup.network}.`);
    const wallet = new MeshWallet({
      networkId: NETWORK_ID[setup.network] as 0 | 1,
      fetcher: setup.provider,
      submitter: setup.provider,
      key: { type: "mnemonic", words },
    });
    await wallet.init();
    const tranche = new TrancheContract({
      provider: setup.provider,
      network: setup.network,
      wallet,
      settings: dep.settings,
      scriptRef: dep.scriptRef ?? undefined,
    });
    return { tranche, address: await wallet.getChangeAddress() };
  })();
  contract.catch(() => (contract = undefined));
  return contract;
}

/** One round: at most one transaction, so two rounds never spend the same coin. */
export async function runKeeper(): Promise<KeeperOutcome> {
  try {
    const { tranche, address } = await keeperContract();
    const results = await runRound(tranche);
    // A provider error message can be long; keep the report readable.
    return { ok: true, address, results: results.map((r) => ({ ...r, error: r.error?.slice(0, 300) })) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
