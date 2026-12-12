// Runs two campaigns that raise in a dollar stablecoin (tUSDM, Moneta's test
// USDM) on preprod, with the wallets of preprod-lifecycle.ts, and records
// every transaction hash in deployments/<network>-stablecoin.json.
//
//   D  completes: two backers pledge tUSDM, a backer batches, the reviewer
//      approves both milestones, and the creator claims a tUSDM stream.
//   E  fails: milestone 1 is approved, milestone 2 is rejected, and both
//      backers take back their pro-rata share in tUSDM.
//
// The creator (the MNEMONIC wallet) must hold at least 210 tUSDM; it sends
// each backer what they pledge.
//
//   TUSDM_UNIT=<policy id + asset name hex> npx tsx scripts/preprod-stablecoin.ts

import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { MeshTxBuilder, MeshWallet, type BuiltTx } from "@meshsdk/core";

import { currencyOfUnit } from "../src/datum.js";
import { createTrancheFromEnv, loadDeployment, loadEnv, waitForTx, waitUntil, type ChainProvider } from "../src/node.js";
import { TrancheContract } from "../src/tranche.js";

const ADA = 1_000_000n;
const USD = 1_000_000n; // tUSDM has 6 decimals
const ACTORS = "preprod-actors.local.json";

const unit = (process.env.TUSDM_UNIT ?? "").trim();
const currency = currencyOfUnit(unit);
const loaded = loadEnv();
if (!loaded.ok) throw new Error(`missing ${loaded.missing.join(", ")}`);
const env = loaded.env;
const deployment = loadDeployment();
if (!deployment?.trancheScriptRef) throw new Error("no published Tranche script: run publish-script first");
if (!existsSync(ACTORS)) throw new Error("no actors: run preprod-lifecycle.ts first");
const LOG = `deployments/${env.network}-stablecoin.json`;

const creatorSide = await createTrancheFromEnv({ env, deployment });
const provider: ChainProvider = creatorSide.provider;
const creatorAddress = await creatorSide.wallet.getChangeAddress();

type Log = Record<string, unknown> & { txs: Record<string, string> };
const log: Log = existsSync(LOG) ? JSON.parse(readFileSync(LOG, "utf8")) : { network: env.network, currency: unit, txs: {} };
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

type Actor = { address: string; tranche: TrancheContract; key: string };
const saved = JSON.parse(readFileSync(ACTORS, "utf8")) as Record<"reviewer" | "alice" | "bob", string[]>;
async function actor(words: string[]): Promise<Actor> {
  const wallet = new MeshWallet({ networkId: env.networkId, fetcher: provider, submitter: provider, key: { type: "mnemonic", words } });
  await wallet.init();
  const tranche = new TrancheContract({ provider, network: env.network, wallet, settings: creatorSide.settings.ref });
  return { address: await wallet.getChangeAddress(), tranche, key: (await tranche.walletKey()).keyHash };
}
const creator: Actor = { address: creatorAddress, tranche: creatorSide.tranche, key: (await creatorSide.tranche.walletKey()).keyHash };
const reviewer = await actor(saved.reviewer);
const alice = await actor(saved.alice);
const bob = await actor(saved.bob);
log.actors = { creator: creator.address, reviewer: reviewer.address, alice: alice.address, bob: bob.address };
save();

const tokenAt = async (address: string) =>
  (await provider.fetchAddressUTxOs(address)).reduce(
    (n, u) => n + BigInt(u.output.amount.find((a) => a.unit === unit)?.quantity ?? "0"),
    0n,
  );

// Send each backer the dollars they pledge, and some ADA for fees and deposits.
if (!log.txs.fund) {
  const tx = new MeshTxBuilder({ fetcher: provider, submitter: provider });
  tx.txOut(alice.address, [{ unit: "lovelace", quantity: String(30n * ADA) }, { unit, quantity: String(90n * USD) }]);
  tx.txOut(bob.address, [{ unit: "lovelace", quantity: String(30n * ADA) }, { unit, quantity: String(120n * USD) }]);
  tx.txOut(reviewer.address, [{ unit: "lovelace", quantity: String(20n * ADA) }]);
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
    goal: 100n * USD,
    currency,
    deadline,
    milestones: [
      { bps: 4_000, deadline: deadline + 30 * MIN },
      { bps: 6_000, deadline: deadline + 60 * MIN },
    ],
    streamMs: 3 * MIN,
    reviewer: reviewerTerm,
  };
  const common = { reviewerName: "A test reviewer wallet run by the Tranche team", milestones: ["Prototype shown", "Guide published"] };
  const d = await creator.tranche.launch({
    ...terms,
    content: {
      ...common,
      title: "Preprod test: raised in dollars, delivered",
      summary: "A short test run on preprod in tUSDM, a test dollar. Two backers pledge dollars, the reviewer approves both milestones, and the creator is paid in dollars.",
    },
  });
  await run("launchD", d.built, creator.address);
  const e = await creator.tranche.launch({
    ...terms,
    content: {
      ...common,
      title: "Preprod test: raised in dollars, stopped halfway",
      summary: "A short test run on preprod in tUSDM, a test dollar. The first milestone is approved, the second is rejected, and the backers take their dollars back.",
    },
  });
  await run("launchE", e.built, creator.address);
  log.campaigns = { D: d.campaignId, E: e.campaignId };
  log.deadline = deadline;
  save();
}
const { D, E } = log.campaigns as { D: string; E: string };
const deadline = log.deadline as number;

// -------------------------------------------------------------- pledges
await run("pledgeD_alice_60", alice.tranche.pledge(D, 60n * USD), alice.address);
await run("pledgeD_bob_50", bob.tranche.pledge(D, 50n * USD), bob.address);
await run("pledgeE_alice_30", alice.tranche.pledge(E, 30n * USD), alice.address);
await run("pledgeE_bob_70", bob.tranche.pledge(E, 70n * USD), bob.address);
await run("batchD", bob.tranche.batch(D), bob.address);
await run("batchE", bob.tranche.batch(E), bob.address);

// ------------------------------------------------------------- finalize
console.log(`waiting for the deadline, ${new Date(deadline).toISOString()}`);
await waitUntil(provider, deadline + 60_000, 3_600_000);
await run("finalizeD", alice.tranche.finalize(D), alice.address);
await run("finalizeE", alice.tranche.finalize(E), alice.address);

// ------------------------------------------- D: approve, claim, approve
await run("approveD_m1", reviewer.tranche.approve(D, undefined, { note: "Prototype shown on preprod." }), reviewer.address);
await run("approveE_m1", reviewer.tranche.approve(E, undefined, { note: "First part done." }), reviewer.address);
if (!log.txs.claimD_m1) {
  const stream = (await creator.tranche.listVestings(creator.key)).find(
    (s) => s.datum.vesting[0]!.policyId === currency.policyId && s.datum.vesting[0]!.total === 44n * USD - 440_000n,
  );
  if (!stream) throw new Error("D's first stream is missing");
  await waitUntil(provider, stream.datum.endTime + 60_000, 3_600_000);
  const before = await tokenAt(creator.address);
  await run("claimD_m1", creator.tranche.claim(stream), creator.address);
  log.claimD_m1_tokens = String((await tokenAt(creator.address)) - before);
  save();
}
await run("approveD_m2", reviewer.tranche.approve(D, undefined, { note: "Guide published." }), reviewer.address);

// ---------------------------------------------------- E: reject, refund
await run("rejectE_m2", reviewer.tranche.reject(E, undefined, { note: "The second part was not delivered." }), reviewer.address);
if (!log.txs.refundE_alice) {
  const r = await alice.tranche.refund(E);
  log.refundE_alice_tokens = String(r.payout);
  await run("refundE_alice", r.built, alice.address);
}
if (!log.txs.refundE_bob) {
  const r = await bob.tranche.refund(E);
  log.refundE_bob_tokens = String(r.payout);
  await run("refundE_bob", r.built, bob.address);
}

const d = (await creator.tranche.getCampaign(D)).datum;
const e = (await creator.tranche.getCampaign(E)).datum;
log.final = {
  D: { status: d.status.kind, released: String(d.released), pool: String(d.pool) },
  E: { status: e.status.kind, released: String(e.released), pool: String(e.pool), shares: String(e.shares) },
};
save();
console.log(JSON.stringify(log.final));
