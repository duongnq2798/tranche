// Server only. A reviewer's record, read from the chain.
//
// Every campaign NFT ever minted under the Tranche policy has a history: the
// transactions that moved it, each leaving the campaign's next state in an
// inline datum. Comparing consecutive states tells what happened:
//   Active{k} -> Active{k+1} or Completed   milestone k approved
//   Active{k} -> Failed, before its date     milestone k rejected by the reviewer
//   Active{k} -> Failed, after its date      the review ran late; anyone ended it
// Closed campaigns count too: their NFT history stays on chain after the burn.
// Transactions never change, so their outputs are cached for the life of the
// server; the list of transactions per NFT is cached for a minute.
import { deserializeAddress } from "@meshsdk/core";
import {
  type CampaignDatum,
  COMMITTEE_APPLY_DELAY,
  COMMITTEE_TOKEN_NAME,
  type CommitteeConfig,
  committeeScripts,
  decodeCommitteeConfig,
  decodeTrancheDatum,
  nftName,
} from "tranche-off-chain";

import { decisionOf } from "@/lib/decision";
import type { ReviewerRecord, ReviewerView } from "@/lib/view";

import { deployment } from "./campaigns";
import { chain, NETWORK_ID } from "./provider";

type Out = { address: string; amount: { unit: string; quantity: string }[]; datum: string | null };
type TxRef = { txHash: string; time: number };

const outputsCache = new Map<string, Out[]>();
/** Most entries any one cache keeps; the oldest go first. */
const CACHE_LIMIT = 5_000;
/** Campaign histories read at once when building a reviewer's record. */
const HISTORY_CONCURRENCY = 8;

function remember<K, V>(cache: Map<K, V>, key: K, value: V): void {
  cache.delete(key);
  cache.set(key, value);
  while (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value as K);
}
const txListCache = new Map<string, { at: number; txs: TxRef[] }>();
let policyCache: { at: number; units: string[] } | undefined;
const TTL = 60_000;

async function koios(path: string, body?: unknown): Promise<unknown> {
  const setup = chain();
  if (!setup.ok || !setup.koios) throw new Error("Koios is not configured");
  const res = await fetch(`${setup.koios.url}/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "content-type": "application/json",
      ...(setup.koios.token ? { authorization: `Bearer ${setup.koios.token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Koios ${path}: ${res.status}`);
  return res.json();
}

/** Every asset unit minted under `policy` (burned ones included). */
async function policyUnits(policy: string): Promise<string[]> {
  if (policyCache && Date.now() - policyCache.at < TTL) return policyCache.units;
  const setup = chain();
  if (!setup.ok) return [];
  let units: string[] = [];
  if (setup.kind === "blockfrost") {
    for (let page = 1; page <= 20; page++) {
      const rows = (await setup.provider.get(`assets/policy/${policy}?page=${page}`)) as { asset: string }[];
      units.push(...rows.map((r) => r.asset));
      if (rows.length < 100) break;
    }
  } else {
    const rows = (await koios(`policy_asset_list?_asset_policy=${policy}`)) as { asset_name: string }[];
    units = rows.map((r) => policy + r.asset_name);
  }
  policyCache = { at: Date.now(), units };
  return units;
}

/** The transactions that moved `unit`, oldest first. */
async function assetTxs(unit: string): Promise<TxRef[]> {
  const hit = txListCache.get(unit);
  if (hit && Date.now() - hit.at < TTL) return hit.txs;
  const setup = chain();
  if (!setup.ok) return [];
  let txs: TxRef[];
  if (setup.kind === "blockfrost") {
    // Every page, not only the first 100: a busy campaign moves many times.
    txs = [];
    for (let page = 1; page <= 20; page++) {
      const rows = (await setup.provider.get(`assets/${unit}/transactions?order=asc&page=${page}`)) as { tx_hash: string; block_time: number }[];
      txs.push(...rows.map((r) => ({ txHash: r.tx_hash, time: r.block_time * 1000 })));
      if (rows.length < 100) break;
    }
  } else {
    const rows = (await koios(
      `asset_txs?_asset_policy=${unit.slice(0, 56)}&_asset_name=${unit.slice(56)}&_history=true`,
    )) as { tx_hash: string; block_time: number; block_height?: number }[];
    txs = rows
      .map((r) => ({ txHash: r.tx_hash, time: r.block_time * 1000, h: r.block_height ?? 0 }))
      .sort((a, b) => a.time - b.time || a.h - b.h)
      .map(({ txHash, time }) => ({ txHash, time }));
  }
  remember(txListCache, unit, { at: Date.now(), txs });
  return txs;
}

async function txOutputs(txHash: string): Promise<Out[]> {
  const hit = outputsCache.get(txHash);
  if (hit) return hit;
  const setup = chain();
  if (!setup.ok) return [];
  let outs: Out[];
  if (setup.kind === "blockfrost") {
    const tx = (await setup.provider.get(`txs/${txHash}/utxos`)) as {
      outputs: { address: string; amount: { unit: string; quantity: string }[]; inline_datum: string | null }[];
    };
    outs = tx.outputs.map((o) => ({ address: o.address, amount: o.amount, datum: o.inline_datum ?? null }));
  } else {
    const rows = (await koios("tx_info", { _tx_hashes: [txHash], _assets: true, _scripts: true })) as {
      outputs: {
        payment_addr: { bech32: string };
        value: string;
        inline_datum: { bytes: string } | null;
        asset_list: { policy_id: string; asset_name: string; quantity: string }[] | null;
      }[];
    }[];
    outs = (rows[0]?.outputs ?? []).map((o) => ({
      address: o.payment_addr.bech32,
      amount: [
        { unit: "lovelace", quantity: o.value },
        ...(o.asset_list ?? []).map((a) => ({ unit: a.policy_id + a.asset_name, quantity: a.quantity })),
      ],
      datum: o.inline_datum?.bytes ?? null,
    }));
  }
  remember(outputsCache, txHash, outs);
  return outs;
}

/** The campaign's states, one per transaction that moved its NFT, oldest first. */
async function campaignStates(unit: string): Promise<{ txHash: string; time: number; datum: CampaignDatum | null }[]> {
  const setup = chain();
  if (!setup.ok) return [];
  const networkId = NETWORK_ID[setup.network];
  const states: { txHash: string; time: number; datum: CampaignDatum | null }[] = [];
  for (const tx of await assetTxs(unit)) {
    const outs = await txOutputs(tx.txHash);
    const out = outs.find((o) => o.amount.some((a) => a.unit === unit) && o.datum);
    let datum: CampaignDatum | null = null;
    if (out?.datum) {
      try {
        const d = decodeTrancheDatum(out.datum, networkId);
        if (d.kind === "campaign") datum = d.campaign;
      } catch {
        datum = null;
      }
    }
    states.push({ txHash: tx.txHash, time: tx.time, datum }); // null: the NFT was burned (closed)
  }
  return states;
}

/** The reviewer's latest decision on the campaign whose NFT is `unit`, if that was its last move. */
export async function reviewerDecisionTx(unit: string): Promise<string | null> {
  try {
    const states = await campaignStates(unit);
    return decisionOf(states[states.length - 2], states[states.length - 1]);
  } catch {
    return null;
  }
}

function reviewerKeyOf(d: CampaignDatum): string {
  return d.reviewer.kind === "committee" ? `committee:${d.reviewer.walletPolicy}` : `${d.reviewer.credential.kind}:${d.reviewer.credential.hash}`;
}

export function reviewerKeyOfView(r: ReviewerView): string {
  return r.kind === "committee" ? `committee:${r.policy}` : `${r.kind}:${r.hash}`;
}

/**
 * What a reviewer has done on this deployment, across every campaign that
 * named it, live or closed. Null when the chain could not be read.
 */
export async function reviewerRecord(reviewer: ReviewerView): Promise<ReviewerRecord | null> {
  const dep = deployment();
  if (!dep) return null;
  const key = reviewerKeyOfView(reviewer);
  try {
    const units = (await policyUnits(dep.policyId)).filter((u) => u.slice(56).startsWith(nftName("")));
    const record: ReviewerRecord = { projects: 0, selfReviewed: 0, approved: 0, rejected: 0, late: 0 };
    // A few at a time: anyone can mint junk campaigns, and a cold cache must
    // not turn one page view into thousands of parallel provider calls.
    const histories: Awaited<ReturnType<typeof campaignStates>>[] = [];
    for (let i = 0; i < units.length; i += HISTORY_CONCURRENCY) {
      histories.push(...(await Promise.all(units.slice(i, i + HISTORY_CONCURRENCY).map((u) => campaignStates(u)))));
    }
    for (const states of histories) {
      const first = states.find((s) => s.datum)?.datum;
      if (!first || reviewerKeyOf(first) !== key) continue;
      record.projects += 1;
      if (first.reviewer.kind === "authorizer" && first.reviewer.credential.hash === first.creator.hash) record.selfReviewed += 1;
      for (let i = 1; i < states.length; i++) {
        const before = states[i - 1]!.datum;
        const after = states[i]!.datum;
        if (!before || !after || before.status.kind !== "active") continue;
        const k = before.status.next;
        if (after.status.kind === "completed" || (after.status.kind === "active" && after.status.next === k + 1)) {
          record.approved += 1;
        } else if (after.status.kind === "failed") {
          const due = before.milestones[k]?.deadline ?? 0;
          if (states[i]!.time > due) record.late += 1;
          else record.rejected += 1;
        }
      }
    }
    return record;
  } catch {
    return null;
  }
}

type In = { txHash: string; outputIndex: number; address: string };
const inputsCache = new Map<string, In[]>();

async function txInputs(txHash: string): Promise<In[]> {
  const hit = inputsCache.get(txHash);
  if (hit) return hit;
  const setup = chain();
  if (!setup.ok) return [];
  let ins: In[];
  if (setup.kind === "blockfrost") {
    const tx = (await setup.provider.get(`txs/${txHash}/utxos`)) as {
      inputs: { tx_hash: string; output_index: number; address: string; collateral?: boolean; reference?: boolean }[];
    };
    ins = tx.inputs
      .filter((i) => !i.collateral && !i.reference)
      .map((i) => ({ txHash: i.tx_hash, outputIndex: i.output_index, address: i.address }));
  } else {
    const rows = (await koios("tx_info", { _tx_hashes: [txHash], _inputs: true })) as {
      inputs: { tx_hash: string; tx_index: number; payment_addr: { bech32: string } }[];
    }[];
    ins = (rows[0]?.inputs ?? []).map((i) => ({ txHash: i.tx_hash, outputIndex: i.tx_index, address: i.payment_addr.bech32 }));
  }
  remember(inputsCache, txHash, ins);
  return ins;
}

/** A committee whose members were checked against its wallet's own script. */
export type VerifiedCommittee = CommitteeConfig & { admin: string };

/**
 * The members and threshold of a frozen committee launched with
 * `launchCommittee`, or null when they cannot be confirmed.
 *
 * Nothing in the wallet's mint transaction is taken on trust: the Settings
 * and wallet scripts are rebuilt from that transaction's inputs (the two
 * seeds and the admin key) as a frozen committee, and the result must be this
 * exact wallet policy. Only then is the datum read, and only from the output
 * holding that Settings' own NFT. A committee set up any other way, or one
 * whose members could still change, is shown as unconfirmed.
 */
export async function committeeConfig(walletPolicy: string, tokenName: string): Promise<VerifiedCommittee | null> {
  try {
    if (tokenName !== COMMITTEE_TOKEN_NAME) return null;
    const setup = chain();
    if (!setup.ok) return null;
    const networkId = NETWORK_ID[setup.network];
    const [mint] = await assetTxs(walletPolicy + tokenName);
    if (!mint) return null;
    const [ins, outs] = await Promise.all([txInputs(mint.txHash), txOutputs(mint.txHash)]);
    const admins = new Set<string>();
    for (const i of ins) {
      try {
        const k = deserializeAddress(i.address).pubKeyHash;
        if (k) admins.add(k);
      } catch {
        // a script or Byron input cannot be the admin
      }
    }
    for (const admin of admins) {
      for (const s of ins) {
        for (const w of ins) {
          if (s === w) continue;
          const scripts = committeeScripts(
            {
              settingsSeed: { txHash: s.txHash, outputIndex: s.outputIndex },
              walletSeed: { txHash: w.txHash, outputIndex: w.outputIndex },
              adminKeyHash: admin,
              frozen: true,
              applyDelay: COMMITTEE_APPLY_DELAY,
              members: [],
              threshold: 1,
            },
            networkId,
          );
          if (scripts.walletPolicy !== walletPolicy) continue;
          const settingsOut = outs.find((o) => o.amount.some((a) => a.unit.startsWith(scripts.settingsPolicy)));
          const config = settingsOut?.datum ? decodeCommitteeConfig(settingsOut.datum) : undefined;
          return config ? { ...config, admin } : null;
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}
