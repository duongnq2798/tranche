// Runs the whole Tranche lifecycle on a public network (preprod) with four
// separate wallets, and records every transaction hash in
// deployments/<network>-lifecycle.json.
//
//   A  completes: two backers pledge, anyone batches and finalizes, the
//      reviewer approves both milestones, the creator claims the stream.
//   B  fails: milestone 1 is approved, milestone 2 is rejected, and both
//      backers take back their pro-rata share of what was not paid.
//
// The creator is the MNEMONIC wallet in .env.local. The reviewer and the two
// backers are fresh wallets funded from it; their mnemonics stay in the
// gitignored preprod-actors.local.json so a failed run can be resumed.
//
//   npx tsx scripts/preprod-lifecycle.ts

import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { MeshTxBuilder, MeshWallet, type BuiltTx } from "@meshsdk/core";

import {
  createTrancheFromEnv,
  loadDeployment,
  loadEnv,
  waitForTx,
  waitUntil,
  type ChainProvider,
} from "../src/node.js";
import { TrancheContract } from "../src/tranche.js";

const ADA = 1_000_000n;
const ACTORS = "preprod-actors.local.json";

const loaded = loadEnv();
if (!loaded.ok) throw new Error(`missing ${loaded.missing.join(", ")}`);
const env = loaded.env;
const deployment = loadDeployment();
if (!deployment) throw new Error("no deployment: run settings-init first");
const LOG = `deployments/${env.network}-lifecycle.json`;

const creatorSide = await createTrancheFromEnv({ env, deployment });
const provider: ChainProvider = creatorSide.provider;
const creatorAddress = await creatorSide.wallet.getChangeAddress();
const network = env.network;

type Log = Record<string, unknown> & { txs: Record<string, string> };
const log: Log = existsSync(LOG) ? JSON.parse(readFileSync(LOG, "utf8")) : { network, txs: {} };
const save = () => writeFileSync(LOG, JSON.stringify(log, null, 2) + "\n");

async function run(step: string, built: BuiltTx | Promise<BuiltTx>, address: string): Promise<string> {
  if (log.txs[step]) return log.txs[step]!;
  const tx = await built;
  await tx.sign();
  await tx.submit();
  await waitForTx(provider, tx.txHash, address, 600_000);
  log.txs[step] = tx.txHash;
  save();
  console.log(`${step.padEnd(28)} ${tx.txHash}`);
  return tx.txHash;
}

// ------------------------------------------------------------ the actors
type Saved = Record<"reviewer" | "alice" | "bob", string[]>;
const saved: Saved = existsSync(ACTORS)
  ? JSON.parse(readFileSync(ACTORS, "utf8"))
  : (() => {
      const brew = () => {
        const b = MeshWallet.brew();
        return Array.isArray(b) ? b : String(b).split(" ");
      };
      const s = { reviewer: brew(), alice: brew(), bob: brew() };
      writeFileSync(ACTORS, JSON.stringify(s));
      return s;
    })();

type Actor = { address: string; tranche: TrancheContract; key: string };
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
    network: network,
    wallet,
    settings: creatorSide.settings.ref,
  });
  return { address: await wallet.getChangeAddress(), tranche, key: (await tranche.walletKey()).keyHash };
}
const creator: Actor = {
  address: creatorAddress,
  tranche: creatorSide.tranche,
  key: (await creatorSide.tranche.walletKey()).keyHash,
};
const reviewer = await actor(saved.reviewer);
const alice = await actor(saved.alice);
const bob = await actor(saved.bob);
log.actors = {
  creator: creator.address,
  reviewer: reviewer.address,
  alice: alice.address,
  bob: bob.address,
};
save();

// Fund the three new wallets: a small UTxO each for collateral, and one to spend.
if (!log.txs.fund) {
  const tx = new MeshTxBuilder({ fetcher: provider, submitter: provider });
  for (const a of [reviewer, alice, bob]) {
    tx.txOut(a.address, [{ unit: "lovelace", quantity: String(10n * ADA) }]);
    tx.txOut(a.address, [{ unit: "lovelace", quantity: String((a === reviewer ? 40n : 200n) * ADA) }]);
  }
  const unsigned = await tx
    .changeAddress(creator.address)
    .selectUtxosFrom(await provider.fetchAddressUTxOs(creator.address))
    .complete();
  const hash = await creatorSide.wallet.submitTx(await creatorSide.wallet.signTx(unsigned));
  await waitForTx(provider, hash, bob.address, 600_000);
  log.txs.fund = hash;
  save();
  console.log(`${"fund".padEnd(28)} ${hash}`);
}

// --------------------------------------------------------------- launch
const MIN = 60_000;
const reviewerTerm = { kind: "authorizer", credential: { kind: "key", hash: reviewer.key } } as const;
if (!log.campaigns) {
  const now = await creator.tranche.now();
  const deadline = now + 14 * MIN;
  const terms = {
    goal: 100n * ADA,
    deadline,
    milestones: [
      { bps: 4_000, deadline: deadline + 30 * MIN },
      { bps: 6_000, deadline: deadline + 60 * MIN },
    ],
    streamMs: 3 * MIN,
    reviewer: reviewerTerm,
  };
  const common = {
    reviewerName: "A test reviewer wallet run by the Tranche team",
    milestones: ["Prototype shown", "Guide published"],
  };
  const a = await creator.tranche.launch({
    ...terms,
    content: {
      ...common,
      title: "Preprod test: a project that delivers",
      summary:
        "A short test run on preprod with test ADA. Two backers pledge, the reviewer approves both milestones, and the creator is paid in two parts.",
    },
  });
  log.txs.launchA = await run("launchA", a.built, creator.address);
  const b = await creator.tranche.launch({
    ...terms,
    content: {
      ...common,
      title: "Preprod test: a project that stops halfway",
      summary:
        "A short test run on preprod with test ADA. The first milestone is approved, the second is rejected, and the backers take back what was not paid.",
    },
  });
  log.txs.launchB = await run("launchB", b.built, creator.address);
  log.campaigns = { A: a.campaignId, B: b.campaignId };
  log.deadline = deadline;
  save();
}
const { A, B } = log.campaigns as { A: string; B: string };
const deadline = log.deadline as number;

// -------------------------------------------------------------- pledges
await run("pledgeA_alice_60", alice.tranche.pledge(A, 60n * ADA), alice.address);
await run("pledgeA_bob_50", bob.tranche.pledge(A, 50n * ADA), bob.address);
await run("pledgeB_alice_30", alice.tranche.pledge(B, 30n * ADA), alice.address);
await run("pledgeB_bob_70", bob.tranche.pledge(B, 70n * ADA), bob.address);
await run("pledgeA_alice_10_extra", alice.tranche.pledge(A, 10n * ADA), alice.address);
if (!log.txs.cancel_alice_10) {
  const extra = (await alice.tranche.listPledges(A)).find((o) => o.datum.amount === 10n * ADA);
  if (!extra) throw new Error("the extra pledge order is missing");
  await run("cancel_alice_10", alice.tranche.cancelPledge(extra), alice.address);
}
// Anyone may batch: here a backer does it.
await run("batchA", bob.tranche.batch(A), bob.address);
await run("batchB", bob.tranche.batch(B), bob.address);

// ------------------------------------------------------------- finalize
console.log(`waiting for the deadline, ${new Date(deadline).toISOString()}`);
await waitUntil(provider, deadline + 60_000, 3_600_000);
await run("finalizeA", alice.tranche.finalize(A), alice.address);
await run("finalizeB", alice.tranche.finalize(B), alice.address);

// ------------------------------------------- A: approve, claim, approve
await run(
  "approveA_m1",
  reviewer.tranche.approve(A, undefined, { note: "Prototype shown on preprod.", evidence: "this run's log" }),
  reviewer.address,
);
await run(
  "approveB_m1",
  reviewer.tranche.approve(B, undefined, { note: "First part done." }),
  reviewer.address,
);
if (!log.txs.claimA_m1) {
  const streams = await creator.tranche.listVestings(creator.key);
  const stream = streams.find((s) => s.datum.vesting[0]!.total === 44n * ADA - 440_000n);
  if (!stream) throw new Error("A's first stream is missing");
  await waitUntil(provider, stream.datum.endTime + 60_000, 3_600_000);
  await run("claimA_m1", creator.tranche.claim(stream), creator.address);
}
await run(
  "approveA_m2",
  reviewer.tranche.approve(A, undefined, { note: "Guide published." }),
  reviewer.address,
);

// ---------------------------------------------------- B: reject, refund
await run(
  "rejectB_m2",
  reviewer.tranche.reject(B, undefined, { note: "The second part was not delivered." }),
  reviewer.address,
);
if (!log.txs.refundB_alice) {
  const r = await alice.tranche.refund(B);
  log.refundB_alice_lovelace = String(r.payout);
  await run("refundB_alice", r.built, alice.address);
}
if (!log.txs.refundB_bob) {
  const r = await bob.tranche.refund(B);
  log.refundB_bob_lovelace = String(r.payout);
  await run("refundB_bob", r.built, bob.address);
}

const a = (await creator.tranche.getCampaign(A)).datum;
const b = (await creator.tranche.getCampaign(B)).datum;
log.final = {
  A: { status: a.status.kind, released: String(a.released), pool: String(a.pool) },
  B: { status: b.status.kind, released: String(b.released), pool: String(b.pool), shares: String(b.shares) },
};
save();
console.log(JSON.stringify(log.final));
