import type { SettingsRef } from "tranche-off-chain";

/** What the server tells every page about the deployment: no secrets. */
export type PublicConfig = {
  network: "preprod" | "preview" | "mainnet";
  /** The Settings instance Tranche is bound to, or null when not deployed. */
  settings: SettingsRef | null;
  trancheAddress: string | null;
  policyId: string | null;
  /** The output holding the Tranche script as a reference script, once published. */
  scriptRef: { txHash: string; outputIndex: number } | null;
  /** True when this deployment runs the keeper, which adds waiting pledges every couple of minutes. */
  keeper: boolean;
  /** Whether the server has a chain provider. */
  online: boolean;
  repo: string;
};

export const REPO_URL = "https://github.com/duongnq2798/tranche";

export function explorerTx(network: PublicConfig["network"], hash: string): string {
  const host = network === "mainnet" ? "cardanoscan.io" : `${network}.cardanoscan.io`;
  return `https://${host}/transaction/${hash}`;
}

export function explorerAddress(network: PublicConfig["network"], address: string): string {
  const host = network === "mainnet" ? "cardanoscan.io" : `${network}.cardanoscan.io`;
  return `https://${host}/address/${address}`;
}
