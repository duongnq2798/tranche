import {
  applyParamsToScript,
  type BuiltTx,
  type Data,
  deserializeAddress,
  guard,
  metadata,
  mint,
  type NetworkInput,
  networkConfig,
  output,
  type PartEntry,
  type PlutusScript,
  type PlutusScriptInput,
  type RedeemerContext,
  referenceInput,
  resolveScriptHash,
  spend,
  TxBuilder,
  type TxWallet,
  type UTxO,
  validity,
} from "@meshsdk/core";
import {
  claimParts,
  slotStart,
  type VestingDatum,
  vestingDatumToData,
  vestingScript,
  vestingScriptAddress,
} from "@contracts-library/meshjs";

import {
  findSettingsUtxo,
  getTrancheValidator,
  LANGUAGE_VERSION,
  type SettingsRef,
  type TrancheProvider,
} from "./contract.js";
import {
  ADA,
  assertLaunchTerms,
  type CampaignDatum,
  type Currency,
  isAda,
  unitOf,
  campaignDatumToData,
  campaignIdOf,
  type Credential,
  decodeTrancheDatum,
  decodeVestingDatum,
  MAX_APPROVE_WINDOW_MS,
  MIN_RESERVE,
  type Milestone,
  nftName,
  type PledgeDatum,
  pledgeDatumToData,
  redeemers,
  refundFor,
  type Reviewer,
  shareName,
  type TrancheParams,
  trancheFor,
} from "./datum.js";
import {
  type CampaignContent,
  campaignContentToMetadata,
  type DecisionNote,
  decisionNoteToMetadata,
  TRANCHE_METADATA_LABEL,
} from "./metadata.js";
import { chainTime, decodeSettings } from "./settings.js";

// Transaction builders for Tranche, one per transition of spec/tranche.md.
// Each returns the built, UNSIGNED transaction: `await built.sign()` then
// `await built.submit()` (the wallet signs), or hand `built.tx` to your own
// signer. Like ./contract.ts, this module has no Node-only dependencies, so a
// browser frontend can use it with a CIP-30 wallet.

/** How long a transaction stays valid when no deadline cuts it shorter. */
export const TX_TTL_MS = 10 * 60_000;
/** Lovelace locked with the campaign NFT for its whole life; returned at close. */
export const DEFAULT_RESERVE = MIN_RESERVE;
/** Lovelace a pledge order carries on top of the pledge; returned with the shares. */
export const DEFAULT_PLEDGE_DEPOSIT = 2_000_000n;
/**
 * Least lovelace an order must carry beyond its pledge. Its backer output
 * returns that lovelace with the share tokens, and the ledger refuses an output
 * below its minimum ADA (about 1.2 ADA with one token), so an order carrying
 * less would make every batch that includes it fail to build.
 */
export const MIN_PLEDGE_DEPOSIT = 1_500_000n;

/**
 * Whether a batch can fold this order in: at least the minimum pledge,
 * ADA only (junk tokens could make its backer output unbuildable), and enough
 * deposit for its backer output. Orders that fail this are left alone; their
 * backers can still cancel them.
 */
export function isBatchable(
  order: { datum: PledgeDatum; utxo: UTxO },
  minPledge: bigint,
  currency: Currency = ADA,
): boolean {
  if (order.datum.amount < minPledge) return false;
  const value = valueOf(order.utxo);
  if (isAda(currency)) {
    const onlyAda = order.utxo.output.amount.every((a) => a.unit === "lovelace");
    return onlyAda && (value.lovelace ?? 0n) >= order.datum.amount + MIN_PLEDGE_DEPOSIT;
  }
  // A token order holds its deposit in ADA and the pledge in the token, nothing else.
  const unit = unitOf(currency);
  const onlyTheseTwo = order.utxo.output.amount.every((a) => a.unit === "lovelace" || a.unit === unit);
  return onlyTheseTwo && (value.lovelace ?? 0n) >= MIN_PLEDGE_DEPOSIT && (value[unit] ?? 0n) >= order.datum.amount;
}

/**
 * ADA put in an output that carries a token tranche or fee: enough for the
 * ledger's min-UTxO. It goes to the creator (with the stream) or the fee
 * address, paid by whoever builds the transaction.
 */
export const TOKEN_OUTPUT_ADA = 2_000_000n;
/** Validity window of an Approve: well inside the validator's limit. */
const APPROVE_WINDOW_MS = Math.min(TX_TTL_MS, MAX_APPROVE_WINDOW_MS);
/** A fee output below the ledger's min-UTxO is topped up by the payer. */
export const MIN_FEE_OUTPUT = 1_000_000n;
/** Most pledge orders one batch folds in, to stay inside the execution budget. */
export const DEFAULT_BATCH_SIZE = 8;
/** An output index no transaction has: the fee output when there is no fee. */
const NO_OUTPUT = 0xffff;
/** A native script no transaction can satisfy: valid only before slot 0. */
const UNSPENDABLE = { type: "before", slot: "0" } as const;

export type Campaign = { utxo: UTxO; datum: CampaignDatum };
export type PledgeOrder = { utxo: UTxO; datum: PledgeDatum };
export type Vesting = { utxo: UTxO; datum: VestingDatum };

/** What a creator chooses at launch. Times are POSIX ms. */
export type LaunchTerms = {
  goal: bigint;
  deadline: number;
  milestones: Milestone[];
  streamMs: number;
  reviewer: Reviewer;
  /** What the campaign raises in: ADA (the default) or a native token. */
  currency?: Currency;
  /** Lovelace locked with the NFT (default `DEFAULT_RESERVE`). */
  reserve?: bigint;
  /** Title, story and milestone names, written to the launch metadata. */
  content?: CampaignContent;
};

export type TrancheContractInput = {
  /** Reads chain state and submits. Give the wallet the same provider object. */
  provider: TrancheProvider;
  /** "preview", "preprod", "mainnet", or a devnet's `customNetwork(...)`. */
  network: NetworkInput;
  /** The wallet that pays, gets the change, and signs. */
  wallet: TxWallet;
  /** The Settings instance holding the protocol parameters. */
  settings: SettingsRef;
  /**
   * An output holding the Tranche script as a reference script (see
   * `publishScript`). With it, transactions read the script instead of
   * carrying it: about 8.9 KB smaller each, so cheaper, and a batch fits
   * more pledges. Without it, the script is attached as before.
   */
  scriptRef?: { txHash: string; outputIndex: number };
};

type Value = Record<string, bigint>;

function valueOf(utxo: UTxO): Value {
  const value: Value = {};
  for (const { unit, quantity } of utxo.output.amount) {
    value[unit] = (value[unit] ?? 0n) + BigInt(quantity);
  }
  return value;
}

function addUnit(value: Value, unit: string, delta: bigint): Value {
  const next = { ...value, [unit]: (value[unit] ?? 0n) + delta };
  if (unit !== "lovelace" && next[unit] === 0n) delete next[unit];
  return next;
}

/** Order references the way the ledger sorts inputs. */
function compareRefs(
  a: { txHash: string; outputIndex: number },
  b: { txHash: string; outputIndex: number },
): number {
  const ha = a.txHash.toLowerCase();
  const hb = b.txHash.toLowerCase();
  return ha < hb ? -1 : ha > hb ? 1 : a.outputIndex - b.outputIndex;
}

const refKey = (r: { txHash: string; outputIndex: number }) => `${r.txHash}#${r.outputIndex}`;
const utxoRef = (u: UTxO) => ({ txHash: u.input.txHash, outputIndex: u.input.outputIndex });

/** A reviewer's note as a metadata part, or nothing. */
function noteMetadata(note: DecisionNote | undefined): PartEntry {
  return (
    note !== undefined &&
    metadata({ metadataLabel: TRANCHE_METADATA_LABEL, value: decisionNoteToMetadata(note) })
  );
}

/** The payment key hash behind an address. */
export function paymentKeyHash(address: string): string {
  const { pubKeyHash } = deserializeAddress(address);
  if (!pubKeyHash) throw new Error(`${address} has no payment key`);
  return pubKeyHash;
}

/** A key credential's required signature; script credentials need parts of their own. */
function authorize(credential: Credential, extra: PartEntry[] | undefined, who: string): PartEntry[] {
  if (extra !== undefined) return extra;
  if (credential.kind === "key") return [guard.pubKey({ keyHash: credential.hash })];
  throw new Error(
    `The ${who} is a script credential: pass the parts that run it (a withdraw-0), ` +
      "e.g. from authorizationParts in @contracts-library/meshjs.",
  );
}

/** Derive the Tranche script, policy id and address for one Settings instance. */
export function trancheScript(settings: SettingsRef): {
  script: PlutusScript;
  policyId: string;
  vestingHash: string;
} {
  const vesting = vestingScript();
  const vestingHash = resolveScriptHash(vesting.code, vesting.version);
  const code = applyParamsToScript(getTrancheValidator(), [
    settings.policyId,
    settings.tokenName,
    vestingHash,
  ]);
  return {
    script: { code, version: LANGUAGE_VERSION },
    policyId: resolveScriptHash(code, LANGUAGE_VERSION),
    vestingHash,
  };
}

export class TrancheContract {
  /** The parameterised multivalidator (mint and spend). */
  readonly script: PlutusScript;
  /** Policy of campaign NFTs and share tokens (= the script hash). */
  readonly policyId: string;
  /** Where campaigns and pledge orders live. */
  readonly address: string;
  /** Hash of the contracts-library vesting script tranches stream through. */
  readonly vestingHash: string;
  /** Address of that vesting script on this network. */
  readonly vestingAddress: string;
  readonly networkId: number;
  /** The script as transactions use it: read from `scriptRef` when given, attached otherwise. */
  readonly scriptSource: PlutusScriptInput;

  private readonly provider: TrancheProvider;
  private readonly wallet: TxWallet;
  private readonly settings: SettingsRef;
  private readonly builder: TxBuilder;

  constructor(input: TrancheContractInput) {
    this.provider = input.provider;
    this.wallet = input.wallet;
    this.settings = input.settings;
    this.builder = new TxBuilder({ network: input.network, provider: input.provider });
    this.networkId = networkConfig(input.network).networkId;
    const { script, policyId, vestingHash } = trancheScript(input.settings);
    this.script = script;
    this.policyId = policyId;
    this.vestingHash = vestingHash;
    this.address = this.builder.scriptAddress(script);
    this.vestingAddress = vestingScriptAddress(this.networkId);
    this.scriptSource = input.scriptRef
      ? { reference: input.scriptRef, scriptHash: policyId, version: LANGUAGE_VERSION }
      : script;
  }

  /**
   * Where `publishScript` puts the reference script: the address of a native
   * script that can never be satisfied (valid only before slot 0), so nobody,
   * the publisher included, can ever spend the output and take the script away.
   */
  get scriptVaultAddress(): string {
    return this.builder.scriptAddress(UNSPENDABLE);
  }

  /**
   * Publish the Tranche script once as a reference script, in an output that
   * can never be spent. Pass the output to later contracts as `scriptRef`.
   * Costs the output's minimum ADA (about 39 ADA for this script), locked for good.
   */
  async publishScript(): Promise<{ built: BuiltTx; scriptRef: { txHash: string; outputIndex: number } }> {
    const built = await this.build([output({ address: this.scriptVaultAddress, value: {}, scriptRef: this.script, label: "script" })]);
    const out = built.outputs.find((o) => o.label === "script");
    if (!out) throw new Error("publishScript: the script output is missing from the built transaction");
    return { built, scriptRef: { txHash: out.txHash, outputIndex: out.outputIndex } };
  }

  nftUnit(campaignId: string): string {
    return this.policyId + nftName(campaignId);
  }

  shareUnit(campaignId: string): string {
    return this.policyId + shareName(campaignId);
  }

  // ------------------------------------------------------------- queries

  private decode(utxo: UTxO) {
    if (!utxo.output.plutusData) return undefined;
    try {
      return decodeTrancheDatum(utxo.output.plutusData, this.networkId);
    } catch {
      return undefined; // anyone can send junk to a script address
    }
  }

  /** Every live campaign: the UTxOs at the script holding a campaign NFT. */
  async listCampaigns(): Promise<Campaign[]> {
    const utxos = await this.provider.fetchAddressUTxOs(this.address);
    const campaigns: Campaign[] = [];
    for (const utxo of utxos) {
      const d = this.decode(utxo);
      if (d?.kind === "campaign" && valueOf(utxo)[this.nftUnit(d.campaign.campaignId)] === 1n) {
        campaigns.push({ utxo, datum: d.campaign });
      }
    }
    return campaigns;
  }

  /** A campaign by id, or undefined once closed (or never launched). */
  async findCampaign(campaignId: string): Promise<Campaign | undefined> {
    const utxos = await this.provider.fetchAddressUTxOs(this.address, this.nftUnit(campaignId));
    for (const utxo of utxos) {
      const d = this.decode(utxo);
      if (d?.kind === "campaign" && d.campaign.campaignId === campaignId) {
        return { utxo, datum: d.campaign };
      }
    }
    return undefined;
  }

  async getCampaign(campaignId: string): Promise<Campaign> {
    const campaign = await this.findCampaign(campaignId);
    if (!campaign) throw new Error(`Campaign ${campaignId} not found at ${this.address}`);
    return campaign;
  }

  /** Pending pledge orders, for one campaign or all. */
  async listPledges(campaignId?: string): Promise<PledgeOrder[]> {
    const utxos = await this.provider.fetchAddressUTxOs(this.address);
    const pledges: PledgeOrder[] = [];
    for (const utxo of utxos) {
      const d = this.decode(utxo);
      if (d?.kind === "pledge" && (campaignId === undefined || d.pledge.campaignId === campaignId)) {
        pledges.push({ utxo, datum: d.pledge });
      }
    }
    return pledges;
  }

  /** Vesting streams whose beneficiary is `beneficiary` (a key hash). */
  async listVestings(beneficiary: string): Promise<Vesting[]> {
    const utxos = await this.provider.fetchAddressUTxOs(this.vestingAddress);
    const streams: Vesting[] = [];
    for (const utxo of utxos) {
      if (!utxo.output.plutusData) continue;
      try {
        const datum = decodeVestingDatum(utxo.output.plutusData);
        if (datum.beneficiary.hash === beneficiary) streams.push({ utxo, datum });
      } catch {
        // another protocol's datum
      }
    }
    return streams;
  }

  /** The Settings UTxO and the protocol parameters it holds. */
  async readSettings(): Promise<{ utxo: UTxO; params: TrancheParams }> {
    const utxo = await findSettingsUtxo(this.provider, this.settings);
    if (!utxo) {
      throw new Error(
        `Settings UTxO not found at ${this.settings.address}. Launch it first (\`just settings-init\`).`,
      );
    }
    return { utxo, params: decodeSettings(utxo.output.plutusData!, this.networkId).state.params };
  }

  /** The wallet's change address and payment key hash. */
  async walletKey(): Promise<{ address: string; keyHash: string }> {
    const { changeAddress } = await this.builder.readPayer(this.wallet);
    return { address: changeAddress, keyHash: paymentKeyHash(changeAddress) };
  }

  /** Share tokens of a campaign held by the wallet. */
  async shareBalance(campaignId: string): Promise<bigint> {
    return (await this.shareBalances([campaignId])).get(campaignId) ?? 0n;
  }

  /**
   * Share tokens of each campaign held by the wallet, from one read. A browser
   * wallet can lag the chain by minutes in both directions: it may not yet
   * show an output someone else sent it (the keeper's batch pays the shares),
   * and it may still show an output that was spent. So the chain's view of the
   * change address replaces the wallet's view of that address. The wallet
   * still covers its other addresses, and stands alone if the chain cannot be
   * read.
   */
  async shareBalances(campaignIds: readonly string[]): Promise<Map<string, bigint>> {
    const { utxos, changeAddress } = await this.builder.readPayer(this.wallet);
    let values: Value[];
    try {
      const atChange = await this.provider.fetchAddressUTxOs(changeAddress);
      values = [
        ...atChange.map(valueOf),
        ...utxos.filter((u) => u.address !== changeAddress).map((u) => u.value as Value),
      ];
    } catch {
      values = utxos.map((u) => u.value as Value); // the wallet's own view is the best there is
    }
    const out = new Map<string, bigint>();
    for (const id of campaignIds) {
      const unit = this.shareUnit(id);
      out.set(id, values.reduce((sum, v) => sum + (v[unit] ?? 0n), 0n));
    }
    return out;
  }

  /** The chain's time, at the start of its slot: a validity bound kept exactly. */
  async now(): Promise<number> {
    return slotStart(this.builder, await chainTime(this.provider));
  }

  // ------------------------------------------------------- shared parts

  private spendCampaign(c: Campaign, data: Data | ((tx: RedeemerContext) => Data)): PartEntry {
    return spend.plutus({
      utxo: c.utxo,
      script: this.scriptSource,
      redeemer: { data },
      label: "campaign-in",
    });
  }

  /** The campaign output again, its pool changed by `delta` of its currency. */
  private continuation(c: Campaign, datum: CampaignDatum, delta = 0n): PartEntry {
    return output({
      address: c.utxo.output.address,
      value: addUnit(valueOf(c.utxo), unitOf(c.datum.currency), delta),
      datum: { type: "inline", data: campaignDatumToData(datum) },
      label: "campaign",
    });
  }

  private follow(assets: Record<string, bigint>): PartEntry {
    return mint.plutus({ script: this.scriptSource, redeemer: { data: redeemers.follow() }, assets });
  }

  private build(parts: PartEntry[]): Promise<BuiltTx> {
    return this.builder.build(parts, { payer: this.wallet });
  }

  // ---------------------------------------------------------- transitions

  /**
   * Launch a campaign owned by the wallet: spend a wallet UTxO as the seed,
   * mint the campaign NFT and lock it with the terms. Returns the campaign id
   * with the transaction.
   */
  async launch(terms: LaunchTerms): Promise<{ built: BuiltTx; campaignId: string }> {
    const { utxo: settingsUtxo, params } = await this.readSettings();
    if (params.paused) throw new Error("The protocol is paused: launches are blocked");
    assertLaunchTerms(terms, params.maxMilestones);
    const reserve = terms.reserve ?? DEFAULT_RESERVE;
    if (reserve < MIN_RESERVE) throw new Error(`The reserve must be at least ${MIN_RESERVE} lovelace`);
    const now = await chainTime(this.provider);
    if (now >= terms.deadline) throw new Error("The fundraising deadline has already passed");

    const { utxos, changeAddress } = await this.builder.readPayer(this.wallet);
    const seed = utxos[0];
    if (seed === undefined) throw new Error("No UTxOs found in wallet");
    const campaignId = campaignIdOf(seed);
    const creatorKey = paymentKeyHash(changeAddress);
    const datum: CampaignDatum = {
      campaignId,
      creator: { kind: "key", hash: creatorKey },
      creatorAddress: changeAddress,
      reviewer: terms.reviewer,
      currency: terms.currency ?? ADA,
      goal: terms.goal,
      deadline: terms.deadline,
      milestones: terms.milestones,
      streamMs: terms.streamMs,
      // The fee terms are copied from Settings now and never change after.
      feeBps: params.feeBps,
      feeAddress: params.feeAddress,
      raised: 0n,
      released: 0n,
      pool: 0n,
      shares: 0n,
      status: { kind: "fundraising" },
    };
    const built = await this.build([
      spend.pubKey({ utxo: seed, label: "seed" }),
      mint.plutus({
        script: this.scriptSource,
        redeemer: { data: (tx) => redeemers.launch(seed, tx.output("campaign")) },
        assets: { [nftName(campaignId)]: 1n },
      }),
      output({
        address: this.address,
        value: { lovelace: reserve, [this.nftUnit(campaignId)]: 1n },
        datum: { type: "inline", data: campaignDatumToData(datum) },
        label: "campaign",
      }),
      referenceInput({ utxo: settingsUtxo, label: "settings" }),
      guard.pubKey({ keyHash: creatorKey }),
      validity({ until: Math.min(now + TX_TTL_MS, terms.deadline) }),
      terms.content !== undefined &&
        metadata({ metadataLabel: TRANCHE_METADATA_LABEL, value: campaignContentToMetadata(terms.content) }),
    ]);
    return { built, campaignId };
  }

  /**
   * Place a pledge order: lock `amount` (plus a deposit that comes back with
   * the shares) at the script. No script runs; a batch folds it in later, and
   * the backer can cancel it until then.
   */
  async pledge(campaignId: string, amount: bigint, deposit = DEFAULT_PLEDGE_DEPOSIT): Promise<BuiltTx> {
    const { datum: c } = await this.getCampaign(campaignId);
    if (c.status.kind !== "fundraising") throw new Error("The campaign is no longer fundraising");
    if ((await chainTime(this.provider)) >= c.deadline) {
      throw new Error("The fundraising deadline has passed");
    }
    const { params } = await this.readSettings();
    if (amount < params.minPledge) throw new Error(`The minimum pledge is ${params.minPledge} (smallest units)`);
    if (deposit < MIN_PLEDGE_DEPOSIT) throw new Error(`A pledge order needs a deposit of at least ${MIN_PLEDGE_DEPOSIT} lovelace`);
    const { address, keyHash } = await this.walletKey();
    return this.build([
      output({
        address: this.address,
        value: isAda(c.currency)
          ? { lovelace: amount + deposit }
          : { lovelace: deposit, [unitOf(c.currency)]: amount },
        datum: {
          type: "inline",
          data: pledgeDatumToData({
            campaignId,
            backer: { kind: "key", hash: keyHash },
            backerAddress: address,
            amount,
          }),
        },
        label: "pledge",
      }),
    ]);
  }

  /** Take a pending pledge order back (the backer signs). */
  async cancelPledge(order: PledgeOrder): Promise<BuiltTx> {
    return this.build([
      spend.plutus({
        utxo: order.utxo,
        script: this.scriptSource,
        redeemer: { data: redeemers.cancelPledge() },
        label: "pledge",
      }),
      ...authorize(order.datum.backer, undefined, "backer"),
    ]);
  }

  /**
   * Fold pending pledge orders into a campaign (anyone can run this): mint the
   * shares, send each backer theirs, add the pledges to the campaign.
   */
  async batch(campaignId: string, maxOrders = DEFAULT_BATCH_SIZE): Promise<BuiltTx> {
    const c = await this.getCampaign(campaignId);
    const { utxo: settingsUtxo, params } = await this.readSettings();
    if (params.paused) throw new Error("The protocol is paused: batches are blocked");
    const now = await chainTime(this.provider);
    if (now >= c.datum.deadline) throw new Error("The fundraising deadline has passed");

    // Only orders a batch can always build (see isBatchable): one bad order
    // must never block the honest ones.
    const orders = (await this.listPledges(campaignId))
      .filter((o) => isBatchable(o, params.minPledge, c.datum.currency))
      .sort((a, b) => compareRefs(utxoRef(a.utxo), utxoRef(b.utxo)))
      .slice(0, maxOrders);
    if (orders.length === 0) throw new Error("No pending pledge orders to batch");
    const total = orders.reduce((sum, o) => sum + o.datum.amount, 0n);
    const shares = this.shareUnit(campaignId);
    const label = (o: PledgeOrder) => `backer:${refKey(utxoRef(o.utxo))}`;
    const isOrder = new Set(orders.map((o) => refKey(utxoRef(o.utxo))));

    return this.build([
      // The validator walks the pledge inputs in ledger order, each paired with
      // the next index of `backer_outs`; the outputs below follow that order.
      this.spendCampaign(c, (tx) =>
        redeemers.batch(
          tx.output("campaign"),
          tx.inputs
            .filter((ref) => isOrder.has(refKey(ref)))
            .map((ref) => tx.output(`backer:${refKey(ref)}`)),
        ),
      ),
      ...orders.map((o) =>
        spend.plutus({
          utxo: o.utxo,
          script: this.scriptSource,
          redeemer: { data: redeemers.batchPledge() },
          label: `pledge:${refKey(utxoRef(o.utxo))}`,
        }),
      ),
      this.follow({ [shareName(campaignId)]: total }),
      this.continuation(
        c,
        {
          ...c.datum,
          raised: c.datum.raised + total,
          pool: c.datum.pool + total,
          shares: c.datum.shares + total,
        },
        total,
      ),
      ...orders.map((o) =>
        output({
          address: o.datum.backerAddress,
          value: { ...addUnit(valueOf(o.utxo), unitOf(c.datum.currency), -o.datum.amount), [shares]: o.datum.amount },
          label: label(o),
        }),
      ),
      referenceInput({ utxo: settingsUtxo, label: "settings" }),
      validity({ until: Math.min(now + TX_TTL_MS, c.datum.deadline) }),
    ]);
  }

  /**
   * After the fundraising deadline (anyone): the campaign becomes active if
   * it met its goal, else failed.
   */
  async finalize(campaignId: string): Promise<BuiltTx> {
    const c = await this.getCampaign(campaignId);
    if (c.datum.status.kind !== "fundraising") throw new Error("The campaign is not fundraising");
    const from = await this.now();
    if (from <= c.datum.deadline) throw new Error("Fundraising is still open");
    const status =
      c.datum.raised >= c.datum.goal ? ({ kind: "active", next: 0 } as const) : ({ kind: "failed" } as const);
    return this.build([
      this.spendCampaign(c, (tx) => redeemers.finalize(tx.output("campaign"))),
      this.continuation(c, { ...c.datum, status }),
      validity({ from }),
    ]);
  }

  /** The creator calls off a campaign that is still fundraising. */
  async cancel(campaignId: string, creatorParts?: PartEntry[]): Promise<BuiltTx> {
    const c = await this.getCampaign(campaignId);
    if (c.datum.status.kind !== "fundraising") throw new Error("The campaign is not fundraising");
    return this.build([
      this.spendCampaign(c, (tx) => redeemers.creatorCancel(tx.output("campaign"))),
      this.continuation(c, { ...c.datum, status: { kind: "failed" } }),
      ...authorize(c.datum.creator, creatorParts, "creator"),
    ]);
  }

  /**
   * The reviewer approves the next milestone: its tranche (less the protocol
   * fee) starts streaming to the creator through the contracts-library linear
   * vesting contract. A committee reviewer passes the parts that spend its
   * smart wallet with the `Spend` redeemer (`walletSpendParts`).
   */
  async approve(campaignId: string, reviewerParts?: PartEntry[], note?: DecisionNote): Promise<BuiltTx> {
    const c = await this.getCampaign(campaignId);
    // The fee was fixed at launch; Approve does not read Settings.
    const t = trancheFor(c.datum, c.datum.feeBps);
    const milestone = c.datum.milestones[t.next]!;
    const start = await this.now();
    const until = Math.min(start + APPROVE_WINDOW_MS, milestone.deadline);
    if (until <= start) throw new Error("The milestone's approval deadline has passed");
    if (t.vested <= 0n) throw new Error("Nothing to release for this milestone");

    const vesting: VestingDatum = {
      beneficiary: c.datum.creator,
      locker: c.datum.creator,
      vesting: [{ policyId: c.datum.currency.policyId, assetName: c.datum.currency.assetName, total: t.vested }],
      startTime: start,
      endTime: start + c.datum.streamMs,
      recoveryTime: start + c.datum.streamMs + 1,
    };
    const reviewer =
      c.datum.reviewer.kind === "authorizer"
        ? authorize(c.datum.reviewer.credential, reviewerParts, "reviewer")
        : (reviewerParts ??
          (() => {
            throw new Error("A committee reviewer approves by spending its smart wallet: pass reviewerParts");
          })());

    return this.build([
      this.spendCampaign(c, (tx) =>
        redeemers.approve(
          tx.output("campaign"),
          tx.output("vest"),
          t.fee > 0n ? tx.output("fee") : NO_OUTPUT,
          start,
        ),
      ),
      this.continuation(
        c,
        {
          ...c.datum,
          released: t.cumulative,
          pool: c.datum.pool - t.tranche,
          status: t.last ? { kind: "completed" } : { kind: "active", next: t.next + 1 },
        },
        -t.tranche,
      ),
      output({
        address: this.vestingAddress,
        value: isAda(c.datum.currency)
          ? { lovelace: t.vested }
          : { lovelace: TOKEN_OUTPUT_ADA, [unitOf(c.datum.currency)]: t.vested },
        datum: { type: "inline", data: vestingDatumToData(vesting) },
        label: "vest",
      }),
      t.fee > 0n &&
        output({
          address: c.datum.feeAddress,
          value: isAda(c.datum.currency)
            ? { lovelace: t.fee > MIN_FEE_OUTPUT ? t.fee : MIN_FEE_OUTPUT }
            : { lovelace: TOKEN_OUTPUT_ADA, [unitOf(c.datum.currency)]: t.fee },
          label: "fee",
        }),
      ...reviewer,
      validity({ from: start, until }),
      noteMetadata(note),
    ]);
  }

  /**
   * Fail an active campaign: the reviewer rejects the next milestone, or,
   * once its deadline has passed, anyone does (`overdue`, the default then).
   */
  async reject(campaignId: string, reviewerParts?: PartEntry[], note?: DecisionNote): Promise<BuiltTx> {
    const c = await this.getCampaign(campaignId);
    if (c.datum.status.kind !== "active") throw new Error("The campaign is not active");
    const milestone = c.datum.milestones[c.datum.status.next]!;
    const from = await this.now();
    const overdue = from > milestone.deadline;
    let auth: PartEntry[] = [];
    if (!overdue) {
      if (c.datum.reviewer.kind === "authorizer") {
        auth = authorize(c.datum.reviewer.credential, reviewerParts, "reviewer");
      } else if (reviewerParts) {
        auth = reviewerParts;
      } else {
        throw new Error("Before the milestone deadline only the committee can reject: pass reviewerParts");
      }
    }
    return this.build([
      this.spendCampaign(c, (tx) => redeemers.reject(tx.output("campaign"))),
      this.continuation(c, { ...c.datum, status: { kind: "failed" } }),
      ...auth,
      overdue && validity({ from }),
      noteMetadata(note),
    ]);
  }

  /**
   * Burn `burn` shares (default: all the wallet holds) of a failed campaign
   * for their pro-rata part of what was not released.
   */
  async refund(campaignId: string, burn?: bigint): Promise<{ built: BuiltTx; payout: bigint }> {
    const c = await this.getCampaign(campaignId);
    if (c.datum.status.kind !== "failed") throw new Error("Refunds open only once a campaign has failed");
    const unit = this.shareUnit(campaignId);
    const { utxos } = await this.builder.readPayer(this.wallet);
    const holding = utxos.filter((u) => (u.value[unit] ?? 0n) > 0n);
    const balance = holding.reduce((sum, u) => sum + u.value[unit]!, 0n);
    const burned = burn ?? balance;
    if (burned <= 0n || burned > balance) throw new Error(`The wallet holds ${balance} shares`);
    const payout = refundFor(c.datum, burned);
    const built = await this.build([
      this.spendCampaign(c, (tx) => redeemers.refund(tx.output("campaign"))),
      ...holding.map((u) => spend.pubKey({ utxo: u })),
      this.follow({ [shareName(campaignId)]: -burned }),
      this.continuation(
        c,
        { ...c.datum, pool: c.datum.pool - payout, shares: c.datum.shares - burned },
        -payout,
      ),
    ]);
    return { built, payout };
  }

  /** The creator burns the NFT of a finished campaign and takes back the reserve. */
  async close(campaignId: string, creatorParts?: PartEntry[]): Promise<BuiltTx> {
    const c = await this.getCampaign(campaignId);
    return this.build([
      this.spendCampaign(c, redeemers.close()),
      this.follow({ [nftName(campaignId)]: -1n }),
      ...authorize(c.datum.creator, creatorParts, "creator"),
    ]);
  }

  /**
   * Claim what has vested of a tranche stream (the creator signs). Built with
   * the contracts-library `claimParts`.
   */
  async claim(stream: Vesting): Promise<BuiltTx> {
    return this.build(
      claimParts({
        vestingUtxo: stream.utxo,
        datum: stream.datum,
        validFrom: await this.now(),
      }),
    );
  }
}
