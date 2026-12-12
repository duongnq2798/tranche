// Server only. Reads every campaign at the Tranche address once, decodes the
// datums with the off-chain library, and joins the content each creator wrote
// into the launch transaction's metadata.
import {
  type CampaignDatum,
  campaignContentFromMetadata,
  type CampaignContent,
  decisionNoteFromMetadata,
  decodeTrancheDatum,
  currencyOfUnit,
  isBatchable,
  nftName,
  type SettingsRef,
  settingsRefFor,
  TRANCHE_METADATA_LABEL,
  trancheScript,
} from "tranche-off-chain";
import { resolvePlutusScriptAddress } from "@meshsdk/core";

import { type CampaignView, currencyView, type DecisionView } from "@/lib/view";

import { chain, NETWORK_ID, settingsDeployment } from "./provider";

export type Deployment = {
  network: string;
  settings: SettingsRef;
  trancheAddress: string;
  policyId: string;
  vestingHash: string;
  scriptRef: { txHash: string; outputIndex: number } | null;
  /** Earlier Tranche policies on this Settings instance: read for reviewer records only. */
  earlierPolicyIds: string[];
};

let deploymentCache: Deployment | null | undefined;

/**
 * The key of the wallet that set up this deployment. Projects it launched are
 * the Tranche team's own examples, and are labelled as such.
 */
export function teamKey(): string | null {
  return settingsDeployment()?.authKeyHash ?? null;
}

/** The deployed Settings ref and the Tranche address bound to it, or null. */
export function deployment(): Deployment | null {
  if (deploymentCache !== undefined) return deploymentCache;
  const d = settingsDeployment();
  if (!d) return (deploymentCache = null);
  const setup = chain();
  const networkId = NETWORK_ID[setup.network];
  const settings = settingsRefFor(d, networkId);
  const { script, policyId, vestingHash } = trancheScript(settings);
  deploymentCache = {
    network: setup.network,
    settings,
    trancheAddress: resolvePlutusScriptAddress(script, networkId),
    policyId,
    vestingHash,
    scriptRef: d.trancheScriptRef ?? null,
    earlierPolicyIds: (d.earlierPolicyIds ?? []).filter((p) => /^[0-9a-f]{56}$/.test(p) && p !== policyId),
  };
  return deploymentCache;
}

const sum = (xs: bigint[]) => xs.reduce((a, b) => a + b, 0n);

function toView(d: CampaignDatum, utxo: { txHash: string; outputIndex: number }): CampaignView {
  const reviewer: CampaignView["reviewer"] =
    d.reviewer.kind === "committee"
      ? { kind: "committee", policy: d.reviewer.walletPolicy, tokenName: d.reviewer.walletTokenName }
      : { kind: d.reviewer.credential.kind, hash: d.reviewer.credential.hash };
  return {
    id: d.campaignId,
    creatorAddress: d.creatorAddress,
    creatorKey: d.creator.hash,
    reviewer,
    currency: currencyView(d.currency),
    goal: d.goal.toString(),
    raised: d.raised.toString(),
    released: d.released.toString(),
    pool: d.pool.toString(),
    shares: d.shares.toString(),
    deadline: d.deadline,
    streamMs: d.streamMs,
    feeBps: d.feeBps,
    milestones: d.milestones.map((m) => ({ bps: m.bps, deadline: m.deadline })),
    status: d.status,
    content: null,
    utxo,
    launchTx: null,
    pending: { count: 0, lovelace: "0" },
  };
}

// ------------------------------------------------------------ metadata

/** Content never changes once launched: keep it for the life of the server. */
const contentCache = new Map<string, { launchTx: string | null; content: CampaignContent | null }>();

async function koiosPost(path: string, body: unknown): Promise<unknown> {
  const setup = chain();
  if (!setup.ok || !setup.koios) throw new Error("Koios is not configured");
  const res = await fetch(`${setup.koios.url}/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(setup.koios.token ? { authorization: `Bearer ${setup.koios.token}` } : {}) },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Koios ${path}: ${res.status}`);
  return res.json();
}

async function mintTxOf(unit: string): Promise<string | null> {
  const setup = chain();
  if (!setup.ok) return null;
  if (setup.kind === "blockfrost") {
    const a = await setup.provider.get(`assets/${unit}`);
    return typeof a?.initial_mint_tx_hash === "string" ? a.initial_mint_tx_hash : null;
  }
  const policy = unit.slice(0, 56);
  const rows = (await koiosPost("asset_info", { _asset_list: [[policy, unit.slice(56)]] })) as { minting_tx_hash?: string }[];
  return rows[0]?.minting_tx_hash ?? null;
}

async function metadataOf(txHash: string): Promise<unknown> {
  const setup = chain();
  if (!setup.ok) return undefined;
  if (setup.kind === "blockfrost") {
    const rows = (await setup.provider.get(`txs/${txHash}/metadata`)) as { label: string; json_metadata: unknown }[];
    return rows.find((r) => r.label === String(TRANCHE_METADATA_LABEL))?.json_metadata;
  }
  const rows = (await koiosPost("tx_metadata", { _tx_hashes: [txHash] })) as { metadata?: Record<string, unknown> }[];
  return rows[0]?.metadata?.[String(TRANCHE_METADATA_LABEL)];
}

async function contentFor(policyId: string, campaignId: string) {
  const hit = contentCache.get(campaignId);
  if (hit) return hit;
  let launchTx: string | null = null;
  let content: CampaignContent | null = null;
  try {
    launchTx = await mintTxOf(policyId + nftName(campaignId));
    if (launchTx) content = campaignContentFromMetadata(await metadataOf(launchTx)) ?? null;
    contentCache.set(campaignId, { launchTx, content });
  } catch {
    // A provider hiccup: show the campaign without its words, try again next time.
  }
  return { launchTx, content };
}

/**
 * The reviewer's note, when the campaign's last move was the reviewer's own
 * decision. Notes on moves anyone can make (finalize, a late review's end,
 * refunds) are not shown: they would not be the reviewer's words.
 */
export async function lastDecision(c: CampaignView): Promise<DecisionView | null> {
  if (c.status.kind === "fundraising" || c.utxo.txHash === c.launchTx) return null;
  const dep = deployment();
  if (!dep) return null;
  try {
    const { reviewerDecisionTx } = await import("./history");
    if ((await reviewerDecisionTx(dep.policyId + nftName(c.id))) !== c.utxo.txHash) return null;
    const note = decisionNoteFromMetadata(await metadataOf(c.utxo.txHash));
    return note && (note.note || note.evidence) ? { txHash: c.utxo.txHash, note } : null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------ campaigns

export type ReadResult =
  | { ok: true; campaigns: CampaignView[] }
  | { ok: false; reason: "no-provider" | "not-deployed" | "provider-error"; message: string };

/** Every live campaign, newest deadline last, with content and pending pledges. */
export async function readCampaigns(): Promise<ReadResult> {
  const setup = chain();
  if (!setup.ok) return { ok: false, reason: "no-provider", message: setup.reason };
  const dep = deployment();
  if (!dep) {
    return { ok: false, reason: "not-deployed", message: `Tranche is not deployed on ${setup.network} yet.` };
  }
  let utxos;
  try {
    utxos = await setup.provider.fetchAddressUTxOs(dep.trancheAddress);
  } catch (e) {
    return { ok: false, reason: "provider-error", message: (e as Error).message ?? "The chain provider did not answer." };
  }
  const networkId = NETWORK_ID[setup.network];
  const campaigns: CampaignView[] = [];
  const pending = new Map<string, bigint[]>();
  const orders: Parameters<typeof isBatchable>[0][] = [];
  for (const u of utxos) {
    if (!u.output.plutusData) continue;
    let d;
    try {
      d = decodeTrancheDatum(u.output.plutusData, networkId);
    } catch {
      continue; // anyone can send junk to a script address
    }
    if (d.kind === "campaign") {
      const nft = dep.policyId + nftName(d.campaign.campaignId);
      if (!u.output.amount.some((a) => a.unit === nft && a.quantity === "1")) continue;
      campaigns.push(toView(d.campaign, { txHash: u.input.txHash, outputIndex: u.input.outputIndex }));
    } else if (d.kind === "pledge") {
      // Count only orders a batch can fold in: an order's datum can claim any
      // amount, so it must be backed by its own lovelace and deposit. (The
      // minimum pledge is checked again when the batch is built.)
      orders.push({ datum: d.pledge, utxo: u });
    }
  }
  // An order counts in its campaign's currency, so match orders once every
  // campaign is known.
  const currencyOf = new Map(campaigns.map((c) => [c.id, c.currency]));
  for (const o of orders) {
    const cur = currencyOf.get(o.datum.campaignId);
    if (!cur || !isBatchable(o, 0n, currencyOfUnit(cur.unit))) continue;
    const list = pending.get(o.datum.campaignId) ?? [];
    list.push(o.datum.amount);
    pending.set(o.datum.campaignId, list);
  }
  await Promise.all(
    campaigns.map(async (c) => {
      const { launchTx, content } = await contentFor(dep.policyId, c.id);
      c.launchTx = launchTx;
      c.content = content;
      const p = pending.get(c.id) ?? [];
      c.pending = { count: p.length, lovelace: sum(p).toString() };
    }),
  );
  campaigns.sort((a, b) => b.deadline - a.deadline);
  return { ok: true, campaigns };
}

export async function readCampaign(id: string): Promise<{ result: ReadResult; campaign: CampaignView | null }> {
  const result = await readCampaigns();
  return { result, campaign: result.ok ? (result.campaigns.find((c) => c.id === id) ?? null) : null };
}
