// Server only. The chain provider and the deployment, read from the server's
// environment. The provider key never reaches the browser: the browser talks
// to /api/chain, which calls this provider.
import { BlockfrostProvider, KoiosProvider } from "@meshsdk/core";
import type { SettingsDeployment } from "tranche-off-chain";

// Bundled at build time (scripts/sync-deployment.mjs writes them), so the
// server never depends on its working directory to find them.
import mainnetDeployment from "@/generated/deployment.mainnet.json";
import preprodDeployment from "@/generated/deployment.preprod.json";
import previewDeployment from "@/generated/deployment.preview.json";

const BUNDLED: Record<Network, unknown> = {
  preprod: preprodDeployment,
  preview: previewDeployment,
  mainnet: mainnetDeployment,
};

export type Network = "preprod" | "preview" | "mainnet";
export const NETWORK_ID: Record<Network, number> = { preprod: 0, preview: 0, mainnet: 1 };

export type ProviderKind = "blockfrost" | "koios";
export type ChainSetup =
  | { ok: true; network: Network; kind: ProviderKind; provider: BlockfrostProvider | KoiosProvider; koios?: { url: string; token: string } }
  | { ok: false; network: Network; reason: string };

/**
 * Remove every provider secret from a message before it leaves the server.
 * Provider errors can quote the request URL, and a Demeter key is part of it.
 */
export function redactSecrets(message: string): string {
  let out = message;
  for (const name of ["DEMETER_API_KEY", "BLOCKFROST_PROJECT_ID", "BLOCKFROST_URL", "KOIOS_TOKEN", "KOIOS_URL", "KEEPER_MNEMONIC", "CRON_SECRET"]) {
    const v = env(name);
    if (v.length >= 8) out = out.split(v).join("[hidden]");
  }
  return out;
}

function env(name: string): string {
  return (process.env[name] ?? "").trim();
}

export function network(): Network {
  const n = env("CARDANO_NETWORK") || env("NEXT_PUBLIC_CARDANO_NETWORK") || "preprod";
  if (n !== "preprod" && n !== "preview" && n !== "mainnet") throw new Error(`Unknown CARDANO_NETWORK ${n}`);
  return n;
}

let cached: ChainSetup | undefined;

/**
 * One of (first match wins):
 *  - BLOCKFROST_PROJECT_ID: a blockfrost.io project id for the network;
 *  - BLOCKFROST_URL: any Blockfrost-compatible endpoint with its auth in the URL;
 *  - DEMETER_API_KEY: a Demeter Blockfrost port key (builds the URL);
 *  - KOIOS_TOKEN and/or KOIOS_URL: Koios, with a token or on its public tier.
 */
export function chain(): ChainSetup {
  if (cached) return cached;
  const net = network();
  const projectId = env("BLOCKFROST_PROJECT_ID");
  const bfUrl = env("BLOCKFROST_URL");
  const demeter = env("DEMETER_API_KEY");
  const koiosToken = env("KOIOS_TOKEN");
  if (projectId) {
    cached = { ok: true, network: net, kind: "blockfrost", provider: new BlockfrostProvider(projectId) };
  } else if (bfUrl || demeter) {
    const url = bfUrl || `https://${demeter}.cardano-${net}.blockfrost-m1.dmtr.host/api/v0`;
    cached = { ok: true, network: net, kind: "blockfrost", provider: new BlockfrostProvider(url) };
  } else if (koiosToken || env("KOIOS_URL")) {
    // A Koios token is optional: Koios also serves a small public tier.
    const custom = env("KOIOS_URL");
    const url = (koiosToken && custom) || `https://${net === "mainnet" ? "api" : net}.koios.rest/api/v1`;
    const name = net === "mainnet" ? "api" : net;
    // Mesh takes either a network name or a full URL as its first argument.
    // (Mesh always sends a bearer header with a URL, so a custom URL needs a token.)
    const provider = custom && koiosToken
      ? new KoiosProvider(custom as never, koiosToken)
      : koiosToken
        ? new KoiosProvider(name, koiosToken)
        : new KoiosProvider(name);
    cached = { ok: true, network: net, kind: "koios", provider, koios: { url, token: koiosToken } };
  } else {
    cached = {
      ok: false,
      network: net,
      reason: "No chain provider is set. Add BLOCKFROST_PROJECT_ID, BLOCKFROST_URL, DEMETER_API_KEY, KOIOS_TOKEN or KOIOS_URL to frontend/.env.local.",
    };
  }
  return cached;
}

let deployment: SettingsDeployment | null | undefined;

/**
 * The Settings deployment Tranche is bound to: TRANCHE_SETTINGS (JSON) if set,
 * else the copy `npm run sync-deployment` made of off-chain/deployments/<network>.json.
 */
export function settingsDeployment(): SettingsDeployment | null {
  if (deployment !== undefined) return deployment;
  const fromEnv = env("TRANCHE_SETTINGS");
  try {
    const j = (fromEnv ? JSON.parse(fromEnv) : BUNDLED[network()]) as SettingsDeployment | null;
    deployment = j && j.seedUtxo && j.authKeyHash ? j : null;
  } catch {
    deployment = null;
  }
  return deployment;
}
