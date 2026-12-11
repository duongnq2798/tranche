import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { type BuiltTx, TxBuilder } from "@meshsdk/core";

import { Committee, COMMITTEE_TOKEN_NAME, type CommitteeDeployment, launchCommittee, reviewVoteTx } from "./committee.js";

import { getTrancheValidator, hasBundledBlueprint } from "./contract.js";
import type { CampaignDatum, Milestone } from "./datum.js";
import {
  type ChainProvider,
  createTrancheFromEnv,
  createWalletFromEnv,
  deploymentFile,
  loadDeployment,
  loadEnv,
  resolveNetwork,
  saveDeployment,
  type TrancheEnv,
  topupOnDevnet,
  waitForTx,
  waitUntil,
} from "./node.js";
import { type KeeperTask, runKeeper } from "./keeper.js";
import { launchSettings } from "./settings.js";
import { paymentKeyHash } from "./tranche.js";

// Runnable entry point for `just dev` / `npm start` and the protocol commands.
// It submits real transactions when the blueprint is bundled and the required
// environment variables are present, and degrades to guidance otherwise.
//
//   npm start                                   status: blueprint, env, settings, campaigns
//   npx tsx src/cli.ts settings-init [delayMs]  launch the Settings instance
//   npx tsx src/cli.ts pause | unpause          propose + apply the pause flag
//   npx tsx src/cli.ts launch <goalAda> <fundraiseMin> <bps,bps,..> <stepMin> [streamMin] [reviewerKeyHash | committee:<id>]
//   npx tsx src/cli.ts pledge <campaignId> <ada>
//   npx tsx src/cli.ts batch | finalize | cancel | approve | reject | refund | close <campaignId>
//   npx tsx src/cli.ts claim                    claim every vested tranche streaming to the wallet
//   npx tsx src/cli.ts keeper [--once]          batch, finalize and end overdue reviews, every minute
//
// Review committees (M-of-N), one member at a time:
//   npx tsx src/cli.ts committee-init <threshold> <member,member,..>   members: addresses or key hashes
//   npx tsx src/cli.ts committee-vote approve|reject <campaignId> <committeeId> <signer,signer,..> [note]
//   npx tsx src/cli.ts committee-sign <vote file> [--hold]            add your signature; submits when complete

const ADA = 1_000_000n;
const fmtAda = (lovelace: bigint) => `${Number(lovelace) / 1e6} ADA`;
const fmtTime = (ms: number) => new Date(ms).toISOString();

function describe(d: CampaignDatum): string {
  const status =
    d.status.kind === "active" ? `active (next milestone ${d.status.next + 1})` : d.status.kind;
  const lines = [
    `campaign ${d.campaignId}`,
    `  status:   ${status}`,
    `  raised:   ${fmtAda(d.raised)} of ${fmtAda(d.goal)} by ${fmtTime(d.deadline)}`,
    `  released: ${fmtAda(d.released)}; held for backers: ${fmtAda(d.pool)}; shares: ${d.shares}`,
    `  reviewer: ${d.reviewer.kind === "authorizer" ? d.reviewer.credential.hash : `committee ${d.reviewer.walletPolicy}`}`,
  ];
  d.milestones.forEach((m, i) =>
    lines.push(`  milestone ${i + 1}: ${m.bps / 100}% by ${fmtTime(m.deadline)}`),
  );
  return lines.join("\n");
}

function requireEnv(): TrancheEnv {
  if (!hasBundledBlueprint()) {
    throw new Error("No blueprint bundled. Build on-chain first: just -f ../on-chain/Justfile build");
  }
  const env = loadEnv();
  if (!env.ok) {
    throw new Error(`Missing required configuration: ${env.missing.join(", ")}. See .env.example.`);
  }
  return env.env;
}

async function connect() {
  const env = requireEnv();
  const deployment = loadDeployment();
  if (deployment === null) {
    throw new Error(
      `No Settings instance (${deploymentFile()} missing). Launch one first: npx tsx src/cli.ts settings-init`,
    );
  }
  return createTrancheFromEnv({ env, deployment });
}

/** Sign with the wallet, submit, and wait until the change address sees it. */
async function submit(
  built: BuiltTx,
  provider: ChainProvider,
  address: string,
  what: string,
): Promise<string> {
  await built.sign();
  await built.submit();
  await waitForTx(provider, built.txHash, address);
  console.log(`${what}\n  tx: ${built.txHash}`);
  return built.txHash;
}

async function printStatus(): Promise<void> {
  if (!hasBundledBlueprint()) {
    console.log("No blueprint bundled.");
    console.log("Build the on-chain component first:  just -f ../on-chain/Justfile build");
    return;
  }
  console.log(`Bundled Tranche validator: ${getTrancheValidator().length / 2} bytes`);

  const env = loadEnv();
  if (!env.ok) {
    console.log("To submit transactions, set the following (see .env.example):");
    for (const key of env.missing) console.log(`  - ${key}`);
    return;
  }
  const deployment = loadDeployment();
  if (deployment === null) {
    console.log("Environment ready. No Settings instance yet; launch one with:");
    console.log("  npx tsx src/cli.ts settings-init");
    return;
  }
  const { settings, tranche } = await createTrancheFromEnv({ env: env.env, deployment });
  console.log(`Settings NFT:      ${settings.ref.policyId}.${settings.ref.tokenName}`);
  console.log(`Settings address:  ${settings.ref.address}`);
  console.log(`Tranche policy id: ${tranche.policyId}`);
  console.log(`Tranche address:   ${tranche.address}`);
  console.log(`Vesting address:   ${tranche.vestingAddress}`);
  try {
    const { params, pending } = await settings.read();
    console.log(
      `Protocol: paused=${params.paused} fee=${params.feeBps / 100}% ` +
        `minPledge=${fmtAda(params.minPledge)} maxMilestones=${params.maxMilestones}`,
    );
    if (pending) console.log(`  pending change, apply after ${fmtTime(pending.applyAfter)}`);
    const campaigns = await tranche.listCampaigns();
    console.log(`${campaigns.length} live campaign(s).`);
    for (const c of campaigns) console.log(describe(c.datum));
  } catch (err) {
    console.log(err instanceof Error ? err.message : String(err));
  }
}

async function settingsInit(applyDelay: number): Promise<void> {
  const env = requireEnv();
  const { wallet, provider } = await createWalletFromEnv(env);
  const address = await wallet.getChangeAddress();
  if (await topupOnDevnet(provider, address, "10000")) {
    console.log(`Funded ${address.slice(0, 20)}… from the devnet faucet.`);
  }
  const { built, deployment } = await launchSettings({
    provider,
    wallet,
    network: await resolveNetwork(env, provider),
    applyDelay,
  });
  await submit(built, provider, address, "Settings launched (unpaused, 1% fee to this wallet).");
  saveDeployment(deployment);
  console.log(`  saved to ${deploymentFile()}; the Tranche script is bound to it.`);
}

async function publishScript(): Promise<void> {
  requireEnv(); // loads CARDANO_NETWORK, which picks the deployment file
  const deployment = loadDeployment();
  if (deployment === null) throw new Error(`No Settings instance (${deploymentFile()} missing). Run settings-init first.`);
  if (deployment.trancheScriptRef) {
    const r = deployment.trancheScriptRef;
    console.log(`Already published at ${r.txHash}#${r.outputIndex}.`);
    return;
  }
  const { tranche, provider, wallet } = await connect();
  const address = await wallet.getChangeAddress();
  const { built, scriptRef } = await tranche.publishScript();
  await submit(built, provider, address, `Tranche script published at ${tranche.scriptVaultAddress} (an address nobody can spend from).`);
  saveDeployment({ ...deployment, trancheScriptRef: scriptRef });
  console.log(`  saved to ${deploymentFile()}; transactions now read the script from it.`);
}

async function setPaused(paused: boolean): Promise<void> {
  const { settings, provider, wallet } = await connect();
  const address = await wallet.getChangeAddress();
  const state = await settings.read();
  if (state.params.paused === paused && state.pending === null) {
    console.log(`Already paused = ${paused}; nothing to do.`);
    return;
  }
  let applyAfter: number;
  if (state.pending?.params.paused === paused) {
    applyAfter = state.pending.applyAfter;
  } else {
    const proposal = await settings.proposePaused(paused);
    await submit(proposal.built, provider, address, `Proposed paused = ${paused}.`);
    applyAfter = proposal.applyAfter;
  }
  console.log(`Waiting until ${fmtTime(applyAfter)} to apply it…`);
  await waitUntil(provider, applyAfter);
  await submit(await settings.apply(), provider, address, `Applied: paused = ${paused}.`);
}

async function launch(args: string[]): Promise<void> {
  const [goalAda, fundraiseMin, bpsList, stepMin, streamMin = "60", reviewer] = args;
  if (!goalAda || !fundraiseMin || !bpsList || !stepMin) {
    throw new Error(
      "usage: launch <goalAda> <fundraiseMinutes> <bps,bps,...> <milestoneStepMinutes> [streamMinutes] [reviewerKeyHash]",
    );
  }
  const { tranche, provider, wallet } = await connect();
  const address = await wallet.getChangeAddress();
  if (await topupOnDevnet(provider, address, "10000")) console.log("Funded from the devnet faucet.");
  const now = await tranche.now();
  const deadline = now + Number(fundraiseMin) * 60_000;
  const milestones: Milestone[] = bpsList.split(",").map((bps, i) => ({
    bps: Number(bps),
    deadline: deadline + (i + 1) * Number(stepMin) * 60_000,
  }));
  const reviewerKey = reviewer ?? (await tranche.walletKey()).keyHash;
  if (!reviewer) {
    console.log(
      "Warning: no reviewer given, so you review your own milestones. Backers are then " +
        "protected only if the goal is missed; name an independent reviewer for real campaigns.",
    );
  }
  const { built, campaignId } = await tranche.launch({
    goal: BigInt(goalAda) * ADA,
    deadline,
    milestones,
    streamMs: Number(streamMin) * 60_000,
    reviewer: reviewerKey.startsWith("committee:")
      ? { kind: "committee", walletPolicy: reviewerKey.slice("committee:".length), walletTokenName: COMMITTEE_TOKEN_NAME }
      : { kind: "authorizer", credential: { kind: "key", hash: reviewerKey } },
  });
  await submit(built, provider, address, `Campaign launched: ${campaignId}`);
}

// ---------------------------------------------------------------- keeper

const describeTask = (t: KeeperTask) =>
  t.kind === "batch"
    ? `batch ${t.orders} pledge(s) into ${t.campaignId}`
    : t.kind === "finalize"
      ? `finalize ${t.campaignId}`
      : `end the overdue review of milestone ${t.milestone + 1} of ${t.campaignId}`;

/** Run the keeper: one transaction at a time, waiting for each, idling a minute when nothing is due. */
async function keeper(once: boolean): Promise<void> {
  const { tranche, provider, wallet } = await connect();
  const address = await wallet.getChangeAddress();
  console.log(`Keeper running from ${address}; it pays the network fees.`);
  for (;;) {
    let sent: string | undefined;
    try {
      for (const r of await runKeeper(tranche)) {
        const stamp = new Date().toISOString();
        if (r.txHash) {
          console.log(`${stamp}  ${describeTask(r.task)}
  tx: ${r.txHash}`);
          sent = r.txHash;
        } else console.log(`${stamp}  could not ${describeTask(r.task)}: ${r.error}`);
      }
      if (sent) await waitForTx(provider, sent, address, 600_000);
    } catch (e) {
      console.log(`${new Date().toISOString()}  round failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (once) return;
    if (!sent) await new Promise((r) => setTimeout(r, 60_000));
  }
}

// ------------------------------------------------------------ committees

const keyHashOf = (s: string) => (/^[0-9a-f]{56}$/i.test(s) ? s.toLowerCase() : paymentKeyHash(s));
const committeeFile = (id: string) => join(dirname(deploymentFile()), "committees", `${id}.json`);

function loadCommittee(id: string): CommitteeDeployment {
  const path = committeeFile(id);
  if (!existsSync(path)) {
    throw new Error(`No committee file ${path}. Ask whoever set the committee up for it; it holds no secret.`);
  }
  return JSON.parse(readFileSync(path, "utf8")) as CommitteeDeployment;
}

async function committeeInit(args: string[]): Promise<void> {
  const [threshold, list] = args;
  if (!threshold || !list) throw new Error("usage: committee-init <threshold> <member,member,...>");
  const env = requireEnv();
  const { wallet, provider } = await createWalletFromEnv(env);
  const address = await wallet.getChangeAddress();
  const network = await resolveNetwork(env, provider);
  const members = list.split(",").map((m) => keyHashOf(m.trim()));
  const { built, deployment, scripts } = await launchCommittee({ provider, network, wallet, members, threshold: Number(threshold) });
  await submit(built, provider, address, `Committee set up: any ${threshold} of ${members.length} members approve together. Its members can never change.`);
  const path = committeeFile(scripts.walletPolicy);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(deployment, null, 2) + "\n");
  console.log(`  committee id: ${scripts.walletPolicy}`);
  console.log(`  saved to ${path}; share this file with the members.`);
  console.log(`  name it as reviewer with: launch ... committee:${scripts.walletPolicy}`);
}

// What a vote file says is only a label: `committee-sign` reads the
// transaction itself and refuses anything other than this committee's vote.
type VoteFile = { campaignId: string; committeeId: string; decision: string; txHash: string; partialTx: string; missing: string[] };

async function finishOrSave(built: BuiltTx, provider: ChainProvider, path: string, vote: Omit<VoteFile, "txHash" | "partialTx" | "missing">, hold: boolean): Promise<void> {
  const missing = built.missing.map((k) => k.keyHash);
  if (missing.length === 0 && !hold) {
    await built.submit();
    await waitForTx(provider, built.txHash);
    console.log(`Every signature collected; the committee's decision is on chain.\n  tx: ${built.txHash}`);
    return;
  }
  const file: VoteFile = { ...vote, txHash: built.txHash, partialTx: built.partialTx, missing };
  writeFileSync(path, JSON.stringify(file, null, 2) + "\n");
  console.log(
    missing.length === 0
      ? `Every signature collected; not submitted (--hold). Submit with: committee-sign ${path}`
      : `Signed. Still to sign: ${missing.join(", ")}.\n  Pass ${path} on; each of them runs: committee-sign ${path}`,
  );
}

async function committeeVote(args: string[]): Promise<void> {
  const [decision, campaignId, committeeId, signerList, ...noteWords] = args;
  if ((decision !== "approve" && decision !== "reject") || !campaignId || !committeeId || !signerList) {
    throw new Error("usage: committee-vote approve|reject <campaignId> <committeeId> <signer,signer,...> [note]");
  }
  const env = requireEnv();
  const { tranche, provider } = await connect();
  const committee = new Committee({ provider, network: await resolveNetwork(env, provider), deployment: loadCommittee(committeeId) });
  const signers = signerList.split(",").map((m) => keyHashOf(m.trim()));
  const parts = await committee.voteParts(signers);
  const note = noteWords.length ? { note: noteWords.join(" ") } : undefined;
  const built = decision === "approve" ? await tranche.approve(campaignId, parts, note) : await tranche.reject(campaignId, parts, note);
  await built.sign(); // this wallet pays; if it is a member, this is also its vote
  await finishOrSave(built, provider, `vote-${campaignId.slice(0, 8)}-${built.txHash.slice(0, 8)}.json`, { campaignId, committeeId, decision }, false);
}

async function committeeSign(args: string[]): Promise<void> {
  const path = args.find((a) => !a.startsWith("--"));
  if (!path) throw new Error("usage: committee-sign <vote file> [--hold]");
  const env = requireEnv();
  const { tranche, provider, wallet } = await connect();
  const vote = JSON.parse(readFileSync(path, "utf8")) as VoteFile;
  if (!vote.committeeId) throw new Error("This vote file names no committee; ask for a new one.");
  const committee = loadCommittee(vote.committeeId);
  const network = await resolveNetwork(env, provider);
  const signer = paymentKeyHash(await wallet.getChangeAddress());
  if (!committee.members.includes(signer)) throw new Error("This wallet is not a member of that committee.");
  const review = await reviewVoteTx({
    cbor: vote.partialTx,
    provider,
    networkId: network === "mainnet" ? 1 : 0,
    tranchePolicy: tranche.policyId,
    walletPolicy: vote.committeeId,
    signer,
  });
  if (review.campaignId !== undefined && review.campaignId !== vote.campaignId) {
    review.problems.push(`The file says campaign ${vote.campaignId}; the transaction acts on ${review.campaignId}.`);
  }
  if (review.decision !== undefined && review.decision !== vote.decision) {
    review.problems.push(`The file says "${vote.decision}"; the transaction would ${review.decision}.`);
  }
  if (review.problems.length > 0) {
    throw new Error(`Not signing. This transaction is not only the committee's vote:\n  - ${review.problems.join("\n  - ")}`);
  }
  const builder = new TxBuilder({ network, provider });
  const built = await builder.fromCbor(vote.partialTx);
  console.log(`Checked the transaction itself: it ${review.decision === "approve" ? "approves" : "rejects"} milestone ${review.milestone} of campaign ${review.campaignId}.`);
  console.log(review.signerCost > 0n ? `  It costs your wallet ${fmtAda(review.signerCost)} (network fee).` : "  It costs your wallet nothing.");
  await built.sign({ signers: wallet });
  await finishOrSave(built, provider, path, { campaignId: vote.campaignId, committeeId: vote.committeeId, decision: vote.decision }, args.includes("--hold"));
}

async function withCampaign(command: string, id: string): Promise<void> {
  const { tranche, provider, wallet } = await connect();
  const address = await wallet.getChangeAddress();
  switch (command) {
    case "show":
      console.log(describe((await tranche.getCampaign(id)).datum));
      for (const o of await tranche.listPledges(id)) {
        console.log(`  pending pledge ${fmtAda(o.datum.amount)} (${o.utxo.input.txHash}#${o.utxo.input.outputIndex})`);
      }
      return;
    case "batch":
      await submit(await tranche.batch(id), provider, address, "Pledges batched.");
      return;
    case "finalize":
      await submit(await tranche.finalize(id), provider, address, "Fundraising finalized.");
      return;
    case "cancel":
      await submit(await tranche.cancel(id), provider, address, "Campaign cancelled; refunds are open.");
      return;
    case "approve":
      await submit(await tranche.approve(id), provider, address, "Milestone approved; its tranche is streaming.");
      return;
    case "reject":
      await submit(await tranche.reject(id), provider, address, "Milestone rejected; refunds are open.");
      return;
    case "refund": {
      const { built, payout } = await tranche.refund(id);
      await submit(built, provider, address, `Refunded ${fmtAda(payout)}.`);
      return;
    }
    case "close":
      await submit(await tranche.close(id), provider, address, "Campaign closed; reserve returned.");
      return;
  }
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  switch (command) {
    case undefined:
    case "status":
      await printStatus();
      break;
    case "settings-init": {
      const delay = Number(args[0] ?? "0");
      if (!Number.isSafeInteger(delay) || delay < 0) throw new Error("usage: settings-init [applyDelayMs]");
      await settingsInit(delay);
      break;
    }
    case "publish-script":
      await publishScript();
      break;
    case "pause":
    case "unpause":
      await setPaused(command === "pause");
      break;
    case "launch":
      await launch(args);
      break;
    case "keeper":
      await keeper(args.includes("--once"));
      break;
    case "committee-init":
      await committeeInit(args);
      break;
    case "committee-vote":
      await committeeVote(args);
      break;
    case "committee-sign":
      await committeeSign(args);
      break;
    case "pledge": {
      const [id, ada] = args;
      if (!id || !ada) throw new Error("usage: pledge <campaignId> <ada>");
      const { tranche, provider, wallet } = await connect();
      const address = await wallet.getChangeAddress();
      if (await topupOnDevnet(provider, address, "10000")) console.log("Funded from the devnet faucet.");
      const built = await tranche.pledge(id, BigInt(Math.round(Number(ada) * 1e6)));
      await submit(built, provider, address, "Pledge order placed; a batch will fold it in.");
      break;
    }
    case "claim": {
      const { tranche, provider, wallet } = await connect();
      const address = await wallet.getChangeAddress();
      const { keyHash } = await tranche.walletKey();
      const streams = await tranche.listVestings(keyHash);
      if (streams.length === 0) console.log("No tranche is streaming to this wallet.");
      for (const s of streams) {
        await submit(await tranche.claim(s), provider, address, "Claimed the vested part of a tranche.");
      }
      break;
    }
    case "show":
    case "batch":
    case "finalize":
    case "cancel":
    case "approve":
    case "reject":
    case "refund":
    case "close":
      if (!args[0]) throw new Error(`usage: ${command} <campaignId>`);
      await withCampaign(command, args[0]);
      break;
    default:
      throw new Error(
        `Unknown command "${command}". Use: status | settings-init | publish-script | pause | unpause | launch | ` +
          "pledge | show | batch | finalize | cancel | approve | reject | refund | close | claim | " +
          "keeper | committee-init | committee-vote | committee-sign",
      );
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
