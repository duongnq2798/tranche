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

/** A two-minute walkthrough with a real Lace wallet on preprod: back a project, then launch one. */
export const DEMO_VIDEO_URL = "https://vimeo.com/1254789017";
/** The same video in Vimeo's player; dnt=1 tells Vimeo to set no cookies and track nothing. */
export const DEMO_VIDEO_EMBED =
  "https://player.vimeo.com/video/1254789017?h=47403dec34&dnt=1&autoplay=1&title=0&byline=0&portrait=0";

/**
 * The same app on each network. The header links from one to the other; set
 * NEXT_PUBLIC_PREPROD_URL / NEXT_PUBLIC_MAINNET_URL to override.
 */
export const NETWORK_SITES: Partial<Record<PublicConfig["network"], string>> = {
  preprod: process.env.NEXT_PUBLIC_PREPROD_URL || "https://tranche-bay.vercel.app",
  mainnet: process.env.NEXT_PUBLIC_MAINNET_URL || "https://tranche-mainnet.vercel.app",
};

export const networkName = (n: PublicConfig["network"]) => (n === "mainnet" ? "Mainnet" : n === "preprod" ? "Preprod" : "Preview");

export function explorerTx(network: PublicConfig["network"], hash: string): string {
  const host = network === "mainnet" ? "cardanoscan.io" : `${network}.cardanoscan.io`;
  return `https://${host}/transaction/${hash}`;
}

export function explorerAddress(network: PublicConfig["network"], address: string): string {
  const host = network === "mainnet" ? "cardanoscan.io" : `${network}.cardanoscan.io`;
  return `https://${host}/address/${address}`;
}

/**
 * Stablecoins a creator can raise in, besides ADA, per network. A campaign's
 * currency is fixed at launch; the contract accepts any native token, and
 * these are the ones the launch form offers. All have 6 decimals, like ADA.
 */
export const STABLECOINS: Record<PublicConfig["network"], { unit: string; ticker: string; about: string }[]> = {
  // Moneta's test USDM, from their faucet at tusdm.moneta.global.
  preprod: [{ unit: "e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c90014df10745553444d", ticker: "tUSDM", about: "Moneta's test dollar (USDM on mainnet)" }],
  preview: [],
  // Moneta's USDM, a fiat-backed dollar stablecoin native to Cardano.
  mainnet: [{ unit: "c48cbb3d5e57ed56e276bc45f99ab39abe94e6cd7ac39fb402da47ad0014df105553444d", ticker: "USDM", about: "Moneta's dollar stablecoin" }],
};

export function stablecoinsOn(network: PublicConfig["network"]) {
  return STABLECOINS[network].filter((s) => /^[0-9a-f]{56}([0-9a-f]{2})*$/.test(s.unit));
}
