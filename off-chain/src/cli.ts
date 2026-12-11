import type { BuiltTx } from "@meshsdk/core";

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
import { launchSettings } from "./settings.js";

// Runnable entry point for `just dev` / `npm start` and the protocol commands.
// It submits real transactions when the blueprint is bundled and the required
// environment variables are present, and degrades to guidance otherwise.
//
//   npm start                                   status: blueprint, env, settings, campaigns
//   npx tsx src/cli.ts settings-init [delayMs]  launch the Settings instance
//   npx tsx src/cli.ts pause | unpause          propose + apply the pause flag
//   npx tsx src/cli.ts launch <goalAda> <fundraiseMin> <bps,bps,..> <stepMin> [streamMin] [reviewerKeyHash]
//   npx tsx src/cli.ts pledge <campaignId> <ada>
//   npx tsx src/cli.ts batch | finalize | cancel | approve | reject | refund | close <campaignId>
//   npx tsx src/cli.ts claim                    claim every vested tranche streaming to the wallet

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
    reviewer: { kind: "authorizer", credential: { kind: "key", hash: reviewerKey } },
  });
  await submit(built, provider, address, `Campaign launched: ${campaignId}`);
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
          "pledge | show | batch | finalize | cancel | approve | reject | refund | close | claim",
      );
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
