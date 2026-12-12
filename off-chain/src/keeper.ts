// The keeper: the housekeeping anyone may do, done on a schedule.
//
// Three Tranche transitions need no particular signer, only someone to send
// them. Left alone, each one keeps people waiting:
//   - Batch: pledge orders wait outside the pot until someone folds them in.
//   - Finalize: after the fundraising deadline the campaign stays "collecting"
//     until someone records whether the goal was met.
//   - Reject once overdue: when a milestone's review date passes without a
//     decision, backers can only take their money back after someone ends
//     the payouts.
// The keeper finds which of these are due and sends them, paying the network
// fee from its own wallet. It holds no power: the validator pins every amount,
// so a keeper can only do what any visitor could, a little sooner.

import type { BuiltTx } from "@meshsdk/core";

import type { CampaignDatum, PledgeDatum } from "./datum.js";
import { isBatchable, type TrancheContract } from "./tranche.js";

export type KeeperTask =
  | { kind: "batch"; campaignId: string; orders: number; deadline: number }
  | { kind: "finalize"; campaignId: string }
  | { kind: "end-late-review"; campaignId: string; milestone: number };

/** Orders per batch: well inside the limits measured on preprod (about 50 fit). */
export const KEEPER_BATCH_SIZE = 20;

/** Slack around a deadline, for slot rounding and a transaction's validity window. */
export const KEEPER_MARGIN_MS = 120_000;
const DEFAULT_MARGIN = KEEPER_MARGIN_MS;

/**
 * What is due now, most urgent first: batches (soonest deadline first, since
 * a batch is refused after the deadline), then finalizations, then overdue
 * reviews. Pure, so it can be tested without a chain.
 */
export function planKeeper(input: {
  campaigns: { datum: CampaignDatum }[];
  /** Pending orders, each marked by whether a batch can fold it in (see isBatchable). */
  pledges: { datum: PledgeDatum; batchable: boolean }[];
  now: number;
  minPledge: bigint;
  paused: boolean;
  /** Slack around deadlines; default KEEPER_MARGIN_MS. */
  margin?: number;
}): KeeperTask[] {
  const { now } = input;
  const KEEPER_MARGIN_MS = input.margin ?? DEFAULT_MARGIN;
  const batches: KeeperTask[] = [];
  const finals: KeeperTask[] = [];
  const late: KeeperTask[] = [];
  for (const { datum: c } of input.campaigns) {
    if (c.status.kind === "fundraising") {
      if (now > c.deadline + KEEPER_MARGIN_MS) {
        finals.push({ kind: "finalize", campaignId: c.campaignId });
      } else if (!input.paused && now < c.deadline - KEEPER_MARGIN_MS) {
        const orders = input.pledges.filter(
          (p) => p.datum.campaignId === c.campaignId && p.batchable,
        ).length;
        if (orders > 0) batches.push({ kind: "batch", campaignId: c.campaignId, orders, deadline: c.deadline });
      }
    } else if (c.status.kind === "active") {
      const due = c.milestones[c.status.next]?.deadline;
      if (due !== undefined && now > due + KEEPER_MARGIN_MS) {
        late.push({ kind: "end-late-review", campaignId: c.campaignId, milestone: c.status.next });
      }
    }
  }
  batches.sort((a, b) => (a as { deadline: number }).deadline - (b as { deadline: number }).deadline);
  return [...batches, ...finals, ...late];
}

/** What is due on the chain now, read through the contract. */
export async function keeperTasks(tranche: TrancheContract, margin?: number): Promise<KeeperTask[]> {
  const [campaigns, pledges, settings, now] = await Promise.all([
    tranche.listCampaigns(),
    tranche.listPledges(),
    tranche.readSettings(),
    tranche.now(),
  ]);
  const currencyOf = new Map(campaigns.map((c) => [c.datum.campaignId, c.datum.currency]));
  return planKeeper({
    campaigns,
    pledges: pledges.map((p) => ({
      datum: p.datum,
      // An order for a campaign that is gone is never batchable.
      batchable: currencyOf.has(p.datum.campaignId) && isBatchable(p, settings.params.minPledge, currencyOf.get(p.datum.campaignId)),
    })),
    now,
    minPledge: settings.params.minPledge,
    paused: settings.params.paused,
    margin,
  });
}

/** The transaction for one task, unsigned. */
export function buildKeeperTask(tranche: TrancheContract, task: KeeperTask): Promise<BuiltTx> {
  switch (task.kind) {
    case "batch":
      return tranche.batch(task.campaignId, KEEPER_BATCH_SIZE);
    case "finalize":
      return tranche.finalize(task.campaignId);
    case "end-late-review":
      return tranche.reject(task.campaignId);
  }
}

export type KeeperResult = { task: KeeperTask; txHash?: string; error?: string };

/**
 * One round: plan, then sign and submit up to `maxTx` transactions with the
 * contract's wallet. A task whose transaction cannot be built or is refused is
 * reported and skipped; the next round tries it again. One transaction per
 * round (the default) never spends a coin the previous one spent.
 */
export async function runKeeper(
  tranche: TrancheContract,
  options: { maxTx?: number; margin?: number } = {},
): Promise<KeeperResult[]> {
  const maxTx = options.maxTx ?? 1;
  const results: KeeperResult[] = [];
  let sent = 0;
  for (const task of await keeperTasks(tranche, options.margin)) {
    if (sent >= maxTx) break;
    try {
      const built = await buildKeeperTask(tranche, task);
      await built.sign();
      await built.submit();
      results.push({ task, txHash: built.txHash });
      sent += 1;
    } catch (e) {
      results.push({ task, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return results;
}
