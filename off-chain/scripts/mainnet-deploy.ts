// Deploys Tranche on Cardano mainnet: launches the Settings instance, then
// publishes the Tranche script as a reference script. Reads the chain through
// Koios's public tier, so it needs no API key. Resumable: each step is saved in
// deployments/mainnet.json and skipped when it is already there.
//
// The signing wallet is a dedicated deploy wallet whose words live in
// mainnet-deployer.local.json (gitignored), never in the repository.
//
//   npx tsx scripts/mainnet-deploy.ts

import { existsSync, readFileSync } from "node:fs";

import { KoiosProvider, MeshWallet } from "@meshsdk/core";

import { loadDeployment, saveDeployment, waitForTx, type ChainProvider } from "../src/node.js";
import { launchSettings, ProtocolSettings } from "../src/settings.js";
import { TrancheContract } from "../src/tranche.js";

process.env.CARDANO_NETWORK = "mainnet";
const FILE = "deployments/mainnet.json";
const WALLET = "mainnet-deployer.local.json";
const APPLY_DELAY_MS = 3_600_000; // a Settings change waits an hour, as on preprod

if (!existsSync(WALLET)) throw new Error(`no ${WALLET}`);
const words = (JSON.parse(readFileSync(WALLET, "utf8")) as { words: string[] }).words;

const provider = new KoiosProvider("api");
const chain = provider as unknown as ChainProvider;
const wallet = new MeshWallet({ networkId: 1, fetcher: provider, submitter: provider, key: { type: "mnemonic", words } });
await wallet.init();
const address = await wallet.getChangeAddress();
const lovelace = (await provider.fetchAddressUTxOs(address)).reduce(
  (n, u) => n + BigInt(u.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0"),
  0n,
);
console.log(`deploy wallet ${address}: ${Number(lovelace) / 1e6} ADA`);
if (lovelace < 50_000_000n) throw new Error("the deploy wallet needs at least 50 ADA");

let deployment = loadDeployment(FILE);
if (!deployment) {
  const { built, deployment: d } = await launchSettings({ provider: chain, wallet, network: "mainnet", applyDelay: APPLY_DELAY_MS });
  await built.sign();
  await built.submit();
  await waitForTx(chain, built.txHash, address, 900_000);
  saveDeployment(d, FILE);
  deployment = d;
  console.log(`settings launched  ${built.txHash}`);
}

if (!deployment.trancheScriptRef) {
  const settings = new ProtocolSettings({ provider: chain, wallet, network: "mainnet", deployment });
  const tranche = new TrancheContract({ provider: chain, network: "mainnet", wallet, settings: settings.ref });
  const { built, scriptRef } = await tranche.publishScript();
  await built.sign();
  await built.submit();
  await waitForTx(chain, built.txHash, address, 900_000);
  deployment = { ...deployment, trancheScriptRef: scriptRef };
  saveDeployment(deployment, FILE);
  console.log(`script published   ${built.txHash}  at ${tranche.scriptVaultAddress}`);
}

const settings = new ProtocolSettings({ provider: chain, wallet, network: "mainnet", deployment });
const tranche = new TrancheContract({ provider: chain, network: "mainnet", wallet, settings: settings.ref, scriptRef: deployment.trancheScriptRef });
console.log(`policy id          ${tranche.policyId}`);
console.log(`script address     ${tranche.address}`);
console.log(JSON.stringify(deployment, null, 2));
