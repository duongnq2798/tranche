// Runs a committee-reviewed project on a public network (preprod) and records
// every transaction hash in deployments/<network>-committee.json.
//
//   1. The reviewer sets up a 2-of-3 review committee (a contracts-library
//      smart wallet) with two more members. The membership is frozen.
//   2. The creator launches a project that names the committee as reviewer.
//   3. Two backers pledge; anyone batches; anyone finalizes after the deadline.
//   4. Two of the three members approve the first milestone together.
//      The second milestone stays open for review until its date.
//
// Wallets: the creator is the MNEMONIC wallet in .env.local; the reviewer and
// backers are the wallets of preprod-lifecycle.ts; the two extra members are
// new wallets that only sign and hold nothing. Every mnemonic stays in the
// gitignored preprod-actors.local.json, so a failed run can be resumed.
//
//   npx tsx scripts/preprod-committee.ts

import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { type BuiltTx, MeshTxBuilder, MeshWallet } from "@meshsdk/core";

import { Committee, launchCommittee } from "../src/committee.js";
import { createTrancheFromEnv, loadDeployment, loadEnv, waitForTx, waitUntil, type ChainProvider } from "../src/node.js";
import { TrancheContract } from "../src/tranche.js";

const ADA = 1_000_000n;
const MIN = 60_000;
const ACTORS = "preprod-actors.local.json";

const loaded = loadEnv();
if (!loaded.ok) throw new Error(`missing ${loaded.missing.join(", ")}`);
const env = loaded.env;
const deployment = loadDeployment();
if (!deployment) throw new Error("no deployment: run settings-init first");
const LOG = `deployments/${env.network}-committee.json`;

const creatorSide = await createTrancheFromEnv({ env, deployment });
const provider: ChainProvider = creatorSide.provider;
const network = env.network;

type Log = Record<string, unknown> & { txs: Record<string, string> };
const log: Log = existsSync(LOG) ? JSON.parse(readFileSync(LOG, "utf8")) : { network, txs: {} };
const save = () => writeFileSync(LOG, JSON.stringify(log, null, 2) + "\n");

async function run(step: string, build: () => Promise<BuiltTx>, signers: MeshWallet[] = []): Promise<string> {
  if (log.txs[step]) return log.txs[step]!;
  const tx = await build();
  await tx.sign(signers.length ? { signers } : undefined);
  await tx.submit();
  await waitForTx(provider, tx.txHash, undefined, 600_000);
  log.txs[step] = tx.txHash;
  save();
  console.log(`${step.padEnd(24)} ${tx.txHash}`);
  return tx.txHash;
}

// ------------------------------------------------------------ the actors
const saved: Record<string, string[]> = JSON.parse(readFileSync(ACTORS, "utf8"));
for (const name of ["member2", "member3"]) {
  if (!saved[name]) {
    const b = MeshWallet.brew();
    saved[name] = Array.isArray(b) ? b : String(b).split(" ");
    writeFileSync(ACTORS, JSON.stringify(saved));
  }
}

type Actor = { wallet: MeshWallet; address: string; tranche: TrancheContract; key: string };
async function actor(words: string[]): Promise<Actor> {
  const wallet = new MeshWallet({
    networkId: env.networkId,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words },
  });
  await wallet.init();
  const tranche = new TrancheContract({
    provider,
    network,
    wallet,
    settings: creatorSide.settings.ref,
    scriptRef: deployment.trancheScriptRef,
  });
  return { wallet, address: await wallet.getChangeAddress(), tranche, key: (await tranche.walletKey()).keyHash };
}
const creator = creatorSide.tranche;
const creatorAddress = await creatorSide.wallet.getChangeAddress();
const reviewer = await actor(saved.reviewer!);
const alice = await actor(saved.alice!);
const bob = await actor(saved.bob!);
const member2 = await actor(saved.member2!);
const member3 = await actor(saved.member3!);
log.actors = {
  creator: creatorAddress,
  reviewer: reviewer.address,
  member2: member2.address,
  member3: member3.address,
  alice: alice.address,
  bob: bob.address,
};
save();

// Top up the reviewer (who pays for the committee) and Alice.
if (!log.txs.fund) {
  const tx = new MeshTxBuilder({ fetcher: provider, submitter: provider });
  tx.txOut(reviewer.address, [{ unit: "lovelace", quantity: String(30n * ADA) }]);
  tx.txOut(alice.address, [{ unit: "lovelace", quantity: String(80n * ADA) }]);
  const unsigned = await tx
    .changeAddress(creatorAddress)
    .selectUtxosFrom(await provider.fetchAddressUTxOs(creatorAddress))
    .complete();
  const hash = await creatorSide.wallet.submitTx(await creatorSide.wallet.signTx(unsigned));
  await waitForTx(provider, hash, alice.address, 600_000);
  log.txs.fund = hash;
  save();
  console.log(`${"fund".padEnd(24)} ${hash}`);
}

// ----------------------------------------------------- 1. the committee
if (!log.committee) {
  const launched = await launchCommittee({
    provider,
    network,
    wallet: reviewer.wallet,
    members: [reviewer.key, member2.key, member3.key],
    threshold: 2,
  });
  log.committee = launched.deployment;
  save();
  await run("committee", async () => launched.built);
}
const committee = new Committee({ provider, network, deployment: log.committee as never });
log.committeeWallet = { policy: committee.scripts.walletPolicy, address: committee.scripts.walletAddress };
save();

// ------------------------------------------------------- 2. the project
if (!log.campaign) {
  const now = await creator.now();
  const deadline = now + 10 * MIN;
  const launched = await creator.launch({
    goal: 50n * ADA,
    deadline,
    milestones: [
      { bps: 5_000, deadline: Date.UTC(2026, 11, 16, 12) },
      { bps: 5_000, deadline: Date.UTC(2026, 11, 23, 12) },
    ],
    streamMs: 30 * MIN,
    reviewer: committee.reviewer,
    content: {
      title: "Preprod test: a project a committee reviews",
      summary:
        "A test run on preprod with test ADA. Three reviewers share one wallet, and any two of them must sign to approve a milestone. No single key can release the money.",
      reviewerName: "A three-person test committee run by the Tranche team",
      milestones: ["Draft shared with the committee", "Final version published"],
    },
  });
  log.campaign = launched.campaignId;
  log.deadline = deadline;
  save();
  await run("launch", async () => launched.built);
}
const C = log.campaign as string;
const deadline = log.deadline as number;

// ------------------------------------------------- 3. back and finalize
await run("pledge_alice_30", () => alice.tranche.pledge(C, 30n * ADA));
await run("pledge_bob_25", () => bob.tranche.pledge(C, 25n * ADA));
await run("batch", () => bob.tranche.batch(C));
console.log(`waiting for the deadline, ${new Date(deadline).toISOString()}`);
await waitUntil(provider, deadline + 60_000, 3_600_000);
await run("finalize", () => alice.tranche.finalize(C));

// ------------------------------------- 4. two of three members approve
await run(
  "approve_m1",
  async () =>
    reviewer.tranche.approve(C, await committee.voteParts([reviewer.key, member2.key]), {
      note: "Two of the three committee members read the draft and signed.",
    }),
  [reviewer.wallet, member2.wallet],
);

const d = (await creator.getCampaign(C)).datum;
log.final = { status: d.status, raised: String(d.raised), released: String(d.released), pool: String(d.pool) };
save();
console.log(JSON.stringify(log.final));
