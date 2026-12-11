// Drives the web app's chain proxy the way the browser does: the Tranche
// library and the app's ProxyProvider over /api/chain, with a mnemonic wallet
// (backer 1 from off-chain/scripts/preprod-lifecycle.ts) standing in for the
// CIP-30 wallet. Run from frontend/ against a running app:
//   ../off-chain/node_modules/.bin/tsx scripts/proxy-check.ts http://127.0.0.1:3000
import { readFileSync, writeFileSync } from "node:fs";
import { MeshWallet } from "@meshsdk/core";
import { settingsRefFor, TrancheContract } from "tranche-off-chain";
import { ProxyProvider } from "../src/lib/client/proxy-provider";

const BASE = process.argv[2] ?? "https://tranche-bay.vercel.app";
// How many pledges to fold into the final batch (the default run used 8).
const ORDERS = Number(process.argv[3] ?? 8);
const OUT = process.argv[4] ?? "../off-chain/deployments/preprod-proxy-check.json";
const CAMPAIGN = "7375843109951fe0c1c6d69dec8ae1174c0e55a600fd88516b150001";
const realFetch = globalThis.fetch;
let calls = 0;
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  if (input === "/api/chain") {
    calls++;
    return realFetch(`${BASE}/api/chain`, init);
  }
  return realFetch(input, init);
}) as typeof fetch;

const words: string[] = JSON.parse(readFileSync("../off-chain/preprod-actors.local.json", "utf8")).alice;
const deployment = JSON.parse(readFileSync("../off-chain/deployments/preprod.json", "utf8"));
const provider = new ProxyProvider();
const wallet = new MeshWallet({ networkId: 0, fetcher: provider, submitter: provider, key: { type: "mnemonic", words } });
await wallet.init();
const address = await wallet.getChangeAddress();
const tranche = new TrancheContract({ provider: provider as never, network: "preprod", wallet, settings: settingsRefFor(deployment, 0), scriptRef: deployment.trancheScriptRef });

async function confirmed(hash: string) {
  for (let i = 0; i < 120; i++) {
    try {
      const utxos = await provider.fetchAddressUTxOs(address);
      if (((await provider.fetchUTxOs(hash)) as unknown[]).length > 0 && (utxos as { input: { txHash: string } }[]).some((u) => u.input.txHash === hash)) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error(`${hash} not confirmed`);
}
const log: Record<string, string> = {};
async function step(name: string, built: Promise<{ sign(): Promise<unknown>; submit(): Promise<unknown>; txHash: string }>) {
  const tx = await built;
  await tx.sign();
  await tx.submit();
  await confirmed(tx.txHash);
  log[name] = tx.txHash;
  console.log(name.padEnd(16), tx.txHash);
}

const before = (await tranche.getCampaign(CAMPAIGN)).datum.raised;
await step("pledge_5", tranche.pledge(CAMPAIGN, 5_000_000n));
const order = (await tranche.listPledges(CAMPAIGN)).find((o) => o.datum.amount === 5_000_000n);
if (!order) throw new Error("order not found through the proxy");
await step("cancel_5", tranche.cancelPledge(order));
for (let i = 1; i <= ORDERS; i++) await step(`pledge_5_${i}`, tranche.pledge(CAMPAIGN, 5_000_000n));
await step("batch", tranche.batch(CAMPAIGN));
const after = (await tranche.getCampaign(CAMPAIGN)).datum.raised;
console.log(`raised ${before} -> ${after}; proxy calls ${calls}`);
writeFileSync(OUT, JSON.stringify({ app: BASE, campaign: CAMPAIGN, txs: log, raisedBefore: String(before), raisedAfter: String(after), proxyCalls: calls }, null, 2) + "\n");
