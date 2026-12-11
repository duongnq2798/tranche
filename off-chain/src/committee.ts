// A review committee: an M-of-N contracts-library smart wallet that a campaign
// can name as its reviewer.
//
// Two contracts-library pieces make one committee:
//  - a Settings instance holding the committee's `WalletConfig` (members and
//    threshold). The smart wallet reads it on every Spend;
//  - a smart wallet, identified by its NFT, whose `Spend` path requires the
//    signatures of at least `threshold` members.
//
// The Tranche validator accepts an approval (or an early rejection) from a
// committee when the transaction spends that wallet through `Spend`. A
// committee decision therefore spends the wallet and recreates it unchanged:
// the wallet loses nothing, and the members' signatures are the vote.
//
// By default the membership is frozen: the Settings' propose credential is a
// native script that no transaction can satisfy, so no change can ever be
// proposed, and the members and threshold stay as launched. The admin key
// (the account that set the committee up) can only close the wallet or the
// Settings, which stops the committee from deciding. A campaign whose
// committee stops deciding fails at its next review date and refunds backers.

import {
  type BuiltTx,
  deserializeAddress,
  type NetworkInput,
  networkConfig,
  output,
  type PartEntry,
  type PlutusScript,
  referenceInput,
  resolveNativeScriptHash,
  resolveScriptHash,
  spend,
  guard,
  toMeshUtxo,
  TxBuilder,
  type TxWallet,
  type UTxO,
} from "@meshsdk/core";
import {
  launchParts,
  SETTINGS_TOKEN_NAME,
  settingsScript,
  settingsScriptAddress,
  smartWalletScript,
  smartWalletScriptAddress,
  walletConfigToData,
  walletMintParts,
  walletSpendRedeemer,
} from "@contracts-library/meshjs";

import { deserializeTx, getTransactionInputs, getTransactionOutputs } from "@meshsdk/core-cst";

import type { TrancheProvider } from "./contract.js";
import { decodeTrancheDatum, type Reviewer } from "./datum.js";

/** "committee" in hex: the asset name of every committee's wallet NFT. */
export const COMMITTEE_TOKEN_NAME = "636f6d6d6974746565";
/** The Settings apply delay every committee launched by `launchCommittee` uses by default (one day). */
export const COMMITTEE_APPLY_DELAY = 86_400_000;
/** Lovelace locked with the committee's Settings NFT and wallet NFT (each). */
const COMMITTEE_MIN_LOVELACE = 3_000_000n;
/** A native script no transaction can satisfy: valid only before slot 0. */
const NOBODY = { type: "before", slot: "0" } as const;

/** Everything needed to find and use a committee again. Persist it. */
export type CommitteeDeployment = {
  /** The UTxO spent to launch the committee's Settings (its NFT is unique by it). */
  settingsSeed: { txHash: string; outputIndex: number };
  /** The UTxO spent to mint the wallet NFT. */
  walletSeed: { txHash: string; outputIndex: number };
  /** Key hash that launched the committee; it can close it, never change members. */
  adminKeyHash: string;
  /** False when the admin may also propose new members (after `applyDelay`). */
  frozen: boolean;
  /** Minimum ms between a proposed membership change and its apply (unfrozen only). */
  applyDelay: number;
  /** The members and threshold at launch. */
  members: string[];
  threshold: number;
};

export type CommitteeScripts = {
  settingsScript: PlutusScript;
  settingsPolicy: string;
  settingsAddress: string;
  walletScript: PlutusScript;
  walletPolicy: string;
  walletAddress: string;
  /** The reviewer value a campaign stores to name this committee. */
  reviewer: Reviewer;
};

/** Hash of the native script nobody can satisfy. */
export function nobodyScriptHash(): string {
  return resolveNativeScriptHash(NOBODY);
}

/** Derive a committee's scripts and addresses from its deployment. */
export function committeeScripts(d: CommitteeDeployment, networkId: number): CommitteeScripts {
  const admin = { kind: "key", hash: d.adminKeyHash } as const;
  const sScript = settingsScript({
    seedUtxo: d.settingsSeed,
    proposeAuth: d.frozen ? { kind: "script", hash: nobodyScriptHash() } : admin,
    applyAuth: admin,
    applyDelay: d.applyDelay,
    settingsTokenName: SETTINGS_TOKEN_NAME,
  });
  const settingsPolicy = resolveScriptHash(sScript.code, sScript.version);
  const wScript = smartWalletScript({
    seedUtxo: d.walletSeed,
    settingsPolicy,
    settingsTokenName: SETTINGS_TOKEN_NAME,
    walletTokenName: COMMITTEE_TOKEN_NAME,
    admin,
  });
  const walletPolicy = resolveScriptHash(wScript.code, wScript.version);
  return {
    settingsScript: sScript,
    settingsPolicy,
    settingsAddress: settingsScriptAddress(sScript, networkId),
    walletScript: wScript,
    walletPolicy,
    walletAddress: smartWalletScriptAddress(wScript, networkId),
    reviewer: { kind: "committee", walletPolicy, walletTokenName: COMMITTEE_TOKEN_NAME },
  };
}

function assertMembers(members: string[], threshold: number): void {
  if (members.length === 0) throw new Error("A committee needs at least one member");
  for (const m of members) {
    if (!/^[0-9a-f]{56}$/.test(m)) throw new Error(`Not a payment key hash: ${m}`);
  }
  if (new Set(members).size !== members.length) throw new Error("A member is listed twice");
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > members.length) {
    throw new Error(`The threshold must be between 1 and ${members.length}`);
  }
}

export type CommitteeInput = {
  provider: TrancheProvider;
  network: NetworkInput;
  /** Pays, signs and becomes the admin. */
  wallet: TxWallet;
};

/**
 * Set up a committee in one transaction: launch its Settings with the members
 * and threshold, and mint its smart wallet. The paying wallet becomes the
 * admin and needs two UTxOs (one seeds each NFT). Returns the unsigned
 * transaction and the deployment to keep once it is submitted.
 */
export async function launchCommittee(
  input: CommitteeInput & { members: string[]; threshold: number; frozen?: boolean; applyDelay?: number },
): Promise<{ built: BuiltTx; deployment: CommitteeDeployment; scripts: CommitteeScripts }> {
  assertMembers(input.members, input.threshold);
  const builder = new TxBuilder({ network: input.network, provider: input.provider });
  const networkId = networkConfig(input.network).networkId;
  const { utxos, changeAddress } = await builder.readPayer(input.wallet);
  const [first, second] = [...utxos].sort((a, b) => (a.txHash + a.outputIndex < b.txHash + b.outputIndex ? -1 : 1));
  if (!first || !second) {
    throw new Error("Setting up a committee needs two UTxOs in the paying wallet; send yourself some ADA first.");
  }
  const adminKeyHash = deserializeAddress(changeAddress).pubKeyHash;
  const deployment: CommitteeDeployment = {
    settingsSeed: { txHash: first.txHash, outputIndex: first.outputIndex },
    walletSeed: { txHash: second.txHash, outputIndex: second.outputIndex },
    adminKeyHash,
    frozen: input.frozen ?? true,
    applyDelay: input.applyDelay ?? COMMITTEE_APPLY_DELAY,
    members: input.members,
    threshold: input.threshold,
  };
  const scripts = committeeScripts(deployment, networkId);
  const admin = { kind: "key", hash: adminKeyHash } as const;
  const parts: PartEntry[] = [
    launchParts({
      script: scripts.settingsScript,
      seedUtxo: toMeshUtxo(first),
      datum: {
        current: walletConfigToData({ members: input.members, threshold: input.threshold }),
        next: null,
        nextApply: null,
      },
      applyAuth: admin,
      networkId: networkId === 1 ? 1 : 0,
      minUtxoLovelace: COMMITTEE_MIN_LOVELACE,
    }),
    walletMintParts({
      script: scripts.walletScript,
      walletTokenName: COMMITTEE_TOKEN_NAME,
      seedUtxo: toMeshUtxo(second),
      datum: { spenders: [], depositors: [] },
      admin,
      networkId: networkId === 1 ? 1 : 0,
    }),
  ];
  const built = await builder.build(parts, { payer: input.wallet });
  return { built, deployment, scripts };
}

/** A launched committee: find its UTxOs and cast its vote. */
export class Committee {
  readonly scripts: CommitteeScripts;
  readonly deployment: CommitteeDeployment;
  private readonly provider: TrancheProvider;

  constructor(input: { provider: TrancheProvider; network: NetworkInput; deployment: CommitteeDeployment }) {
    this.provider = input.provider;
    this.deployment = input.deployment;
    this.scripts = committeeScripts(input.deployment, networkConfig(input.network).networkId);
  }

  get reviewer(): Reviewer {
    return this.scripts.reviewer;
  }

  /** The wallet UTxO: the one at the wallet address holding its NFT. */
  async walletUtxo(): Promise<UTxO> {
    const unit = this.scripts.walletPolicy + COMMITTEE_TOKEN_NAME;
    const found = (await this.provider.fetchAddressUTxOs(this.scripts.walletAddress, unit)).find((u) =>
      u.output.amount.some((a) => a.unit === unit),
    );
    if (!found) throw new Error("The committee's wallet was not found; was it closed?");
    return found;
  }

  /** The Settings UTxO holding the members and threshold. */
  async settingsUtxo(): Promise<UTxO> {
    const unit = this.scripts.settingsPolicy + SETTINGS_TOKEN_NAME;
    const found = (await this.provider.fetchAddressUTxOs(this.scripts.settingsAddress, unit)).find(
      (u) => u.output.plutusData !== undefined,
    );
    if (!found) throw new Error("The committee's settings were not found; was it closed?");
    return found;
  }

  /**
   * The parts of a committee decision, to pass as `reviewerParts` to
   * `TrancheContract.approve` or `reject`. `signers` are the members who sign
   * this transaction; at least `threshold` of them. The wallet is spent
   * through `Spend` and recreated with exactly its value and datum, so it
   * loses nothing; the transaction fee is paid by whoever builds it.
   */
  async voteParts(signers: string[]): Promise<PartEntry[]> {
    const members = new Set(this.deployment.members);
    const counted = new Set(signers.filter((s) => members.has(s)));
    if (counted.size < this.deployment.threshold) {
      throw new Error(
        `A committee decision needs ${this.deployment.threshold} of its ${members.size} members; ${counted.size} given.`,
      );
    }
    const [wallet, settings] = await Promise.all([this.walletUtxo(), this.settingsUtxo()]);
    return [
      ...[...counted].map((keyHash) => guard.pubKey({ keyHash })),
      spend.plutus({ utxo: wallet, script: this.scripts.walletScript, redeemer: { data: walletSpendRedeemer() } }),
      referenceInput({ utxo: settings, label: "committee-settings" }),
      output({
        address: wallet.output.address,
        value: Object.fromEntries(wallet.output.amount.map((a) => [a.unit, BigInt(a.quantity)])),
        datum: { type: "inline", data: { type: "CBOR", content: wallet.output.plutusData! } },
        label: "committee-wallet",
      }),
    ];
  }
}

// ---------------------------------------------------------- checking a vote

/** What a committee vote transaction really does, read from its body. */
export type VoteReview = {
  /** The decision the campaign datum actually changes to. */
  decision?: "approve" | "reject";
  campaignId?: string;
  /** The milestone (1-based) being decided. */
  milestone?: number;
  /** Lovelace this signer's own coins lose: the fee and any minimum-ADA top-up, if it pays. */
  signerCost: bigint;
  /** Reasons not to sign. Empty means the transaction is only this vote. */
  problems: string[];
};

type Assets = Map<string, bigint>;

/** Most a paying member may add on top of the fee, for minimum-ADA top-ups. */
const PAYER_TOP_UP = 2_000_000n;

function assetsOf(amount: { unit: string; quantity: string }[]): Assets {
  const m: Assets = new Map();
  for (const a of amount) m.set(a.unit, (m.get(a.unit) ?? 0n) + BigInt(a.quantity));
  return m;
}

function sameAssets(a: Assets, b: Assets): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) if (b.get(k) !== v) return false;
  return true;
}

function keyHashOfAddress(address: string): string | undefined {
  try {
    return deserializeAddress(address).pubKeyHash || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Read a committee vote transaction before signing it, without trusting
 * anything said about it. It must spend exactly one Tranche campaign and this
 * committee's wallet, recreate the wallet unchanged, move the campaign by one
 * approval or rejection, do nothing else (no certificates, withdrawals,
 * governance actions or foreign mints), and cost the signer's own coins no more
 * than the network fee plus a small top-up: the member who pays may have to
 * bring an output (the fee or the stream) up to the ledger's minimum ADA.
 */
export async function reviewVoteTx(input: {
  cbor: string;
  provider: TrancheProvider;
  networkId: number;
  /** Policy id of the Tranche script (campaign NFTs are minted under it). */
  tranchePolicy: string;
  /** The committee's wallet policy id. */
  walletPolicy: string;
  /** Payment key hash of the member about to sign. */
  signer: string;
}): Promise<VoteReview> {
  const problems: string[] = [];
  const tx = deserializeTx(input.cbor);
  const body = tx.body();
  if ((body.certs()?.size() ?? 0) > 0) problems.push("It carries certificates (staking or governance changes).");
  if ((body.withdrawals()?.size ?? 0) > 0) problems.push("It withdraws staking rewards.");
  if (body.votingProcedures() || body.proposalProcedures()) problems.push("It votes on or proposes a governance action.");
  for (const policy of new Set([...(body.mint()?.keys() ?? [])].map((id) => String(id).slice(0, 56)))) {
    if (policy !== input.tranchePolicy) problems.push(`It mints or burns tokens under another policy (${policy}).`);
  }

  const refs = [
    ...getTransactionInputs(input.cbor),
    ...[...(body.collateral()?.values() ?? [])].map((i) => ({ txHash: String(i.transactionId()), outputIndex: Number(i.index()) })),
  ];
  const spent: UTxO[] = [];
  for (const r of refs) {
    const [u] = await input.provider.fetchUTxOs(r.txHash, r.outputIndex);
    if (!u) {
      problems.push(`One of its inputs (${r.txHash}#${r.outputIndex}) is already spent or unknown.`);
      continue;
    }
    spent.push(u);
  }
  const collateral = new Set(refs.slice(getTransactionInputs(input.cbor).length).map((r) => `${r.txHash}#${r.outputIndex}`));
  const inputs = spent.filter((u) => !collateral.has(`${u.input.txHash}#${u.input.outputIndex}`));
  const outputs = getTransactionOutputs(input.cbor);

  // The signer's own coins: inputs at their key, against outputs back to it.
  let signerCost = 0n;
  const signerIn: Assets = new Map();
  const signerOut: Assets = new Map();
  for (const u of inputs) {
    if (keyHashOfAddress(u.output.address) !== input.signer) continue;
    for (const [k, v] of assetsOf(u.output.amount)) signerIn.set(k, (signerIn.get(k) ?? 0n) + v);
  }
  for (const o of outputs) {
    if (keyHashOfAddress(o.output.address) !== input.signer) continue;
    for (const [k, v] of assetsOf(o.output.amount)) signerOut.set(k, (signerOut.get(k) ?? 0n) + v);
  }
  for (const [k, v] of signerIn) {
    const lost = v - (signerOut.get(k) ?? 0n);
    if (lost <= 0n) continue;
    if (k === "lovelace") signerCost = lost;
    else problems.push(`It takes ${lost} of your token ${k}.`);
  }
  const fee = BigInt(body.fee());
  if (signerCost > fee + PAYER_TOP_UP) {
    problems.push(`It takes ${signerCost} lovelace of your own, more than the ${fee} lovelace fee and a minimum-ADA top-up.`);
  }

  // This committee's wallet: spent once and recreated unchanged.
  const walletUnit = input.walletPolicy + COMMITTEE_TOKEN_NAME;
  const holds = (amount: { unit: string; quantity: string }[], unit: string) => amount.some((a) => a.unit === unit && BigInt(a.quantity) > 0n);
  const walletIns = inputs.filter((u) => holds(u.output.amount, walletUnit));
  const walletOuts = outputs.filter((o) => holds(o.output.amount, walletUnit));
  if (walletIns.length !== 1 || walletOuts.length !== 1) {
    problems.push("It does not spend this committee's wallet exactly once.");
  } else {
    const [wi, wo] = [walletIns[0]!.output, walletOuts[0]!.output];
    if (wi.address !== wo.address || !sameAssets(assetsOf(wi.amount), assetsOf(wo.amount)) || (wi.plutusData ?? "") !== (wo.plutusData ?? "")) {
      problems.push("It does not give the committee's wallet back exactly as it was.");
    }
  }

  // The campaign: one in, one out, moved by one decision.
  const campaignUnit = (amount: { unit: string }[]) =>
    amount.find((a) => a.unit.startsWith(input.tranchePolicy) && a.unit.length > 56)?.unit;
  const campaignIns = inputs.filter((u) => u.output.plutusData && campaignUnit(u.output.amount));
  const review: VoteReview = { signerCost, problems };
  if (campaignIns.length !== 1) {
    problems.push("It does not spend exactly one Tranche campaign.");
    return review;
  }
  const unit = campaignUnit(campaignIns[0]!.output.amount)!;
  const out = outputs.find((o) => holds(o.output.amount, unit));
  let before: ReturnType<typeof decodeTrancheDatum> | undefined;
  let after: ReturnType<typeof decodeTrancheDatum> | undefined;
  try {
    before = decodeTrancheDatum(campaignIns[0]!.output.plutusData!, input.networkId);
    after = out?.output.plutusData ? decodeTrancheDatum(out.output.plutusData, input.networkId) : undefined;
  } catch {
    // reported below
  }
  if (before?.kind !== "campaign" || after?.kind !== "campaign") {
    problems.push("It does not carry the campaign on to a new state.");
    return review;
  }
  const b = before.campaign;
  const a = after.campaign;
  review.campaignId = b.campaignId;
  if (b.reviewer.kind !== "committee" || b.reviewer.walletPolicy !== input.walletPolicy) {
    problems.push("This committee is not the reviewer of that campaign.");
  }
  if (b.status.kind !== "active") {
    problems.push("That campaign is not waiting for a review.");
    return review;
  }
  review.milestone = b.status.next + 1;
  if (a.status.kind === "failed") review.decision = "reject";
  else if ((a.status.kind === "active" && a.status.next === b.status.next + 1) || a.status.kind === "completed") review.decision = "approve";
  else problems.push("The campaign's new state is neither an approval nor a rejection.");
  return review;
}
