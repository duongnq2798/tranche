import {
  type Data,
  deserializeDatum,
  mConStr,
  mConStr0,
  mConStr1,
  serializeAddressObj,
} from "@meshsdk/core";
import {
  addressToData,
  type Credential,
  credentialToData,
  type VestingDatum,
  vestingDatumToData,
} from "@contracts-library/meshjs";

// Off-chain mirror of the on-chain types in ../on-chain/lib/tranche/types.ak.
// The constructor layout MUST match the Aiken declarations exactly: the
// validator compares the datums it is given with the ones it expects, byte for
// byte. Encoders produce Mesh `Data`; decoders read the JSON form that
// `deserializeDatum` returns. This module has no Node-only dependencies.

export type { Credential };

/** One milestone: its share of the amount raised, and its approval deadline. */
export type Milestone = {
  /** Share of the amount raised, in basis points (all milestones sum to 10 000). */
  bps: number;
  /** POSIX ms by which the reviewer must approve it. */
  deadline: number;
};

/** Who approves milestones. */
export type Reviewer =
  | { kind: "authorizer"; credential: Credential }
  | { kind: "committee"; walletPolicy: string; walletTokenName: string };

export type Status =
  | { kind: "fundraising" }
  | { kind: "active"; next: number }
  | { kind: "failed" }
  | { kind: "completed" };

/**
 * The asset a campaign raises, pays out and refunds in: ADA (both fields
 * empty) or one native token, such as a stablecoin. Hex strings.
 */
export type Currency = { policyId: string; assetName: string };

export const ADA: Currency = { policyId: "", assetName: "" };

export const isAda = (c: Currency): boolean => c.policyId === "";

/** The Mesh asset unit of a currency: "lovelace", or policy id + asset name. */
export const unitOf = (c: Currency): string => (isAda(c) ? "lovelace" : c.policyId + c.assetName);

/** The currency a Mesh asset unit names. */
export function currencyOfUnit(unit: string): Currency {
  if (unit === "lovelace" || unit === "") return ADA;
  if (!/^[0-9a-f]{56}([0-9a-f]{2}){0,32}$/.test(unit)) throw new Error(`not an asset unit: ${unit}`);
  return { policyId: unit.slice(0, 56), assetName: unit.slice(56) };
}

/** The terms and state of one campaign. Amounts are bigint, in the smallest unit of `currency`. */
export type CampaignDatum = {
  campaignId: string;
  creator: Credential;
  /** Bech32 address of the creator. */
  creatorAddress: string;
  reviewer: Reviewer;
  currency: Currency;
  goal: bigint;
  /** End of fundraising, POSIX ms. */
  deadline: number;
  milestones: Milestone[];
  /** How long each released tranche streams for, in ms. */
  streamMs: number;
  /** Protocol fee on each release (bps), fixed from Settings at launch. */
  feeBps: number;
  /** Bech32 address the fee goes to, fixed from Settings at launch. */
  feeAddress: string;
  raised: bigint;
  released: bigint;
  pool: bigint;
  shares: bigint;
  status: Status;
};

/** A pending pledge order. */
export type PledgeDatum = {
  campaignId: string;
  backer: Credential;
  /** Bech32 address the share tokens are sent to. */
  backerAddress: string;
  amount: bigint;
};

/** The protocol parameters held by the contracts-library Settings instance. */
export type TrancheParams = {
  paused: boolean;
  /** Fee on each released tranche, in basis points (at most 500 on-chain). */
  feeBps: number;
  /** Bech32 address that receives the fee. */
  feeAddress: string;
  maxMilestones: number;
  /** Smallest pledge a batch accepts, in lovelace. */
  minPledge: bigint;
};

export const BPS_TOTAL = 10_000n;
/** The validator rejects any fee above this, whatever Settings says. */
export const MAX_FEE_BPS = 500;
/** Smallest share of the goal one milestone may release (validator `min_tranche`). */
export const MIN_TRANCHE = 10_000_000n;
/** Smallest lovelace reserve locked with a campaign NFT (validator `min_reserve`). */
export const MIN_RESERVE = 5_000_000n;
/** Longest validity window of an Approve (validator `max_approve_window`). */
export const MAX_APPROVE_WINDOW_MS = 3_600_000;

// ------------------------------------------------------------ identifiers

/**
 * A campaign's id: the first 26 bytes of the seed transaction id, then the
 * seed output index as 2 big-endian bytes (28 bytes, hex). Mirrors
 * `campaign_id_of`.
 */
export function campaignIdOf(seed: { txHash: string; outputIndex: number }): string {
  if (!Number.isInteger(seed.outputIndex) || seed.outputIndex < 0 || seed.outputIndex > 0xffff) {
    throw new Error("The seed output index must fit in 2 bytes");
  }
  return (
    seed.txHash.slice(0, 52).toLowerCase() + seed.outputIndex.toString(16).padStart(4, "0")
  );
}

/** Hex asset name of a campaign's NFT: `"c" ++ campaign_id`. */
export function nftName(campaignId: string): string {
  return "63" + campaignId;
}

/** Hex asset name of a campaign's share token: `"s" ++ campaign_id`. */
export function shareName(campaignId: string): string {
  return "73" + campaignId;
}

// --------------------------------------------------------------- encoders

const bool = (b: boolean): Data => (b ? mConStr1([]) : mConStr0([]));

export function milestoneToData(m: Milestone): Data {
  return mConStr0([BigInt(m.bps), BigInt(m.deadline)]);
}

export function reviewerToData(r: Reviewer): Data {
  return r.kind === "authorizer"
    ? mConStr0([credentialToData(r.credential)])
    : mConStr1([r.walletPolicy, r.walletTokenName]);
}

export function statusToData(s: Status): Data {
  switch (s.kind) {
    case "fundraising":
      return mConStr(0, []);
    case "active":
      return mConStr(1, [BigInt(s.next)]);
    case "failed":
      return mConStr(2, []);
    case "completed":
      return mConStr(3, []);
  }
}

export function campaignDatumToData(d: CampaignDatum): Data {
  // TrancheDatum.Campaign wraps the record: Constr 0 [CampaignDatum].
  return mConStr0([
    mConStr0([
      d.campaignId,
      credentialToData(d.creator),
      addressToData(d.creatorAddress),
      reviewerToData(d.reviewer),
      d.currency.policyId,
      d.currency.assetName,
      d.goal,
      BigInt(d.deadline),
      d.milestones.map(milestoneToData),
      BigInt(d.streamMs),
      BigInt(d.feeBps),
      addressToData(d.feeAddress),
      d.raised,
      d.released,
      d.pool,
      d.shares,
      statusToData(d.status),
    ]),
  ]);
}

export function pledgeDatumToData(p: PledgeDatum): Data {
  // TrancheDatum.Pledge: Constr 1 [PledgeDatum].
  return mConStr1([
    mConStr0([p.campaignId, credentialToData(p.backer), addressToData(p.backerAddress), p.amount]),
  ]);
}

/** `TrancheSettings { params }`: the typed Settings value is a 1-field record. */
export function trancheSettingsToData(p: TrancheParams): Data {
  return mConStr0([
    mConStr0([
      bool(p.paused),
      BigInt(p.feeBps),
      addressToData(p.feeAddress),
      BigInt(p.maxMilestones),
      p.minPledge,
    ]),
  ]);
}

/** The redeemers, constructor for constructor with `MintAction`/`SpendAction`. */
export const redeemers = {
  launch: (seed: { txHash: string; outputIndex: number }, out: number): Data =>
    mConStr0([mConStr0([seed.txHash, BigInt(seed.outputIndex)]), BigInt(out)]),
  follow: (): Data => mConStr1([]),
  batch: (out: number, backerOuts: number[]): Data =>
    mConStr(0, [BigInt(out), backerOuts.map(BigInt)]),
  finalize: (out: number): Data => mConStr(1, [BigInt(out)]),
  creatorCancel: (out: number): Data => mConStr(2, [BigInt(out)]),
  approve: (out: number, vestOut: number, feeOut: number, start: number): Data =>
    mConStr(3, [BigInt(out), BigInt(vestOut), BigInt(feeOut), BigInt(start)]),
  reject: (out: number): Data => mConStr(4, [BigInt(out)]),
  refund: (out: number): Data => mConStr(5, [BigInt(out)]),
  close: (): Data => mConStr(6, []),
  cancelPledge: (): Data => mConStr(7, []),
  batchPledge: (): Data => mConStr(8, []),
};

// --------------------------------------------------------------- decoders

/** Plutus data in the JSON form `deserializeDatum` returns. */
type Json = {
  constructor?: number | bigint;
  fields?: Json[];
  int?: number | bigint;
  bytes?: string;
  list?: Json[];
};

function constr(j: Json | undefined, what: string): { index: number; fields: Json[] } {
  const c = j?.constructor;
  if ((typeof c !== "number" && typeof c !== "bigint") || !Array.isArray(j?.fields)) {
    throw new Error(`Expected a constructor for ${what}`);
  }
  return { index: Number(c), fields: j!.fields! };
}

function int(j: Json | undefined, what: string): bigint {
  if (typeof j?.int !== "number" && typeof j?.int !== "bigint") {
    throw new Error(`Expected an integer for ${what}`);
  }
  return BigInt(j.int);
}

function bytes(j: Json | undefined, what: string): string {
  if (typeof j?.bytes !== "string") throw new Error(`Expected bytes for ${what}`);
  return j.bytes;
}

function list(j: Json | undefined, what: string): Json[] {
  if (!Array.isArray(j?.list)) throw new Error(`Expected a list for ${what}`);
  return j!.list!;
}

function credentialFromJson(j: Json | undefined): Credential {
  const { index, fields } = constr(j, "a credential");
  return { kind: index === 0 ? "key" : "script", hash: bytes(fields[0], "a credential hash") };
}

/** Constructor indices as numbers, as `serializeAddressObj` expects them. */
function normalize(j: Json): unknown {
  if (Array.isArray(j.fields)) {
    return { constructor: Number(j.constructor), fields: j.fields.map(normalize) };
  }
  if (j.int !== undefined) return { int: Number(j.int) };
  return j;
}

function addressFromJson(j: Json | undefined, networkId: number): string {
  constr(j, "an address");
  return serializeAddressObj(normalize(j!) as never, networkId);
}

function statusFromJson(j: Json | undefined): Status {
  const { index, fields } = constr(j, "a status");
  switch (index) {
    case 0:
      return { kind: "fundraising" };
    case 1:
      return { kind: "active", next: Number(int(fields[0], "next")) };
    case 2:
      return { kind: "failed" };
    case 3:
      return { kind: "completed" };
    default:
      throw new Error(`Unknown status constructor ${index}`);
  }
}

function reviewerFromJson(j: Json | undefined): Reviewer {
  const { index, fields } = constr(j, "a reviewer");
  return index === 0
    ? { kind: "authorizer", credential: credentialFromJson(fields[0]) }
    : {
        kind: "committee",
        walletPolicy: bytes(fields[0], "wallet policy"),
        walletTokenName: bytes(fields[1], "wallet token name"),
      };
}

/** A `TrancheDatum` read from an inline datum (CBOR hex). */
export type TrancheDatum =
  | { kind: "campaign"; campaign: CampaignDatum }
  | { kind: "pledge"; pledge: PledgeDatum };

export function decodeTrancheDatum(cbor: string, networkId: number): TrancheDatum {
  const outer = constr(deserializeDatum<Json>(cbor), "a TrancheDatum");
  const inner = constr(outer.fields[0], "a datum record");
  let f = inner.fields;
  if (outer.index === 0) {
    // A campaign launched before campaigns chose a currency has 15 fields and
    // raises ADA: read it as if the two currency fields were empty.
    if (f.length === 15) f = [...f.slice(0, 4), { bytes: "" } as Json, { bytes: "" } as Json, ...f.slice(4)];
    return {
      kind: "campaign",
      campaign: {
        campaignId: bytes(f[0], "campaign_id"),
        creator: credentialFromJson(f[1]),
        creatorAddress: addressFromJson(f[2], networkId),
        reviewer: reviewerFromJson(f[3]),
        currency: { policyId: bytes(f[4], "currency_policy"), assetName: bytes(f[5], "currency_name") },
        goal: int(f[6], "goal"),
        deadline: Number(int(f[7], "deadline")),
        milestones: list(f[8], "milestones").map((m) => {
          const ms = constr(m, "a milestone").fields;
          return {
            bps: Number(int(ms[0], "bps")),
            deadline: Number(int(ms[1], "milestone deadline")),
          };
        }),
        streamMs: Number(int(f[9], "stream_ms")),
        feeBps: Number(int(f[10], "fee_bps")),
        feeAddress: addressFromJson(f[11], networkId),
        raised: int(f[12], "raised"),
        released: int(f[13], "released"),
        pool: int(f[14], "pool"),
        shares: int(f[15], "shares"),
        status: statusFromJson(f[16]),
      },
    };
  }
  if (outer.index === 1) {
    return {
      kind: "pledge",
      pledge: {
        campaignId: bytes(f[0], "campaign_id"),
        backer: credentialFromJson(f[1]),
        backerAddress: addressFromJson(f[2], networkId),
        amount: int(f[3], "amount"),
      },
    };
  }
  throw new Error(`Unknown TrancheDatum constructor ${outer.index}`);
}

/** Decode `TrancheSettings { params }` from its JSON form. */
export function trancheParamsFromJson(j: unknown, networkId: number): TrancheParams {
  const outer = constr(j as Json, "TrancheSettings");
  const f = constr(outer.fields[0], "TrancheParams").fields;
  const paused = constr(f[0], "paused").index === 1;
  return {
    paused,
    feeBps: Number(int(f[1], "fee_bps")),
    feeAddress: addressFromJson(f[2], networkId),
    maxMilestones: Number(int(f[3], "max_milestones")),
    minPledge: int(f[4], "min_pledge"),
  };
}

/** Decode a contracts-library `VestingDatum` from an inline datum (CBOR hex). */
export function decodeVestingDatum(cbor: string): VestingDatum {
  const f = constr(deserializeDatum<Json>(cbor), "VestingDatum").fields;
  return {
    beneficiary: credentialFromJson(f[0]),
    locker: credentialFromJson(f[1]),
    vesting: list(f[2], "vesting").map((a) => {
      const af = constr(a, "VestedAsset").fields;
      return {
        policyId: bytes(af[0], "policy"),
        assetName: bytes(af[1], "name"),
        total: int(af[2], "total"),
      };
    }),
    startTime: Number(int(f[3], "start_time")),
    endTime: Number(int(f[4], "end_time")),
    recoveryTime: Number(int(f[5], "recovery_time")),
  };
}

export { vestingDatumToData };

// ----------------------------------------------------------- the arithmetic

/** Basis points released once milestones `0..=k` are approved. */
export function cumulativeBps(milestones: Milestone[], k: number): number {
  return milestones.slice(0, k + 1).reduce((acc, m) => acc + m.bps, 0);
}

/** What approving the next milestone releases, as the validator computes it. */
export function trancheFor(
  d: CampaignDatum,
  feeBps: number,
): { next: number; cumulative: bigint; tranche: bigint; fee: bigint; vested: bigint; last: boolean } {
  if (d.status.kind !== "active") throw new Error("The campaign is not active");
  const next = d.status.next;
  const cumulative = (d.raised * BigInt(cumulativeBps(d.milestones, next))) / BPS_TOTAL;
  const tranche = cumulative - d.released;
  const fee = (tranche * BigInt(feeBps)) / BPS_TOTAL;
  return {
    next,
    cumulative,
    tranche,
    fee,
    vested: tranche - fee,
    last: next + 1 === d.milestones.length,
  };
}

/** What burning `burned` shares pays out, as the validator computes it. */
export function refundFor(d: CampaignDatum, burned: bigint): bigint {
  if (burned <= 0n || burned > d.shares) throw new Error("Invalid number of shares to burn");
  return burned === d.shares ? d.pool : (d.pool * burned) / d.shares;
}

/** Check launch terms the way the validator will, so a bad launch fails early. */
/**
 * Longest gap this library accepts between the fundraising deadline and the
 * first review date, and between two review dates. The contract sets no upper
 * bound, so a far-off date with a reviewer who never acts would hold backers'
 * money until that date; the tools refuse to launch such terms.
 */
export const MAX_MILESTONE_GAP_MS = 366 * 86_400_000;

export function assertLaunchTerms(
  t: { goal: bigint; deadline: number; milestones: Milestone[]; streamMs: number },
  maxMilestones: number,
): void {
  if (t.goal <= 0n) throw new Error("goal must be positive");
  if (t.streamMs <= 0) throw new Error("streamMs must be positive");
  if (t.milestones.length === 0) throw new Error("at least one milestone is required");
  if (t.milestones.length > maxMilestones) {
    throw new Error(`at most ${maxMilestones} milestones are allowed`);
  }
  let after = t.deadline;
  let sum = 0;
  for (const m of t.milestones) {
    if (!(m.bps > 0)) throw new Error("every milestone must release a positive share");
    if (t.goal * BigInt(m.bps) < MIN_TRANCHE * BPS_TOTAL) {
      throw new Error(
        `every milestone must release at least ${Number(MIN_TRANCHE) / 1e6} ADA of the goal`,
      );
    }
    if (!(m.deadline > after)) {
      throw new Error("milestone deadlines must increase, starting after the fundraising deadline");
    }
    if (m.deadline - after > MAX_MILESTONE_GAP_MS) {
      throw new Error("each milestone's review date must be within a year of the one before it");
    }
    after = m.deadline;
    sum += m.bps;
  }
  if (sum !== 10_000) throw new Error(`milestone shares must sum to 10000 bps (got ${sum})`);
}

// ------------------------------------------------------------ committees

/** A review committee's members and threshold, as its Settings holds them. */
export type CommitteeConfig = { members: string[]; threshold: number };

/**
 * Read a committee's `WalletConfig` from the inline datum of its Settings
 * output (`SettingsDatum { current: WalletConfig { members, threshold }, .. }`).
 * Undefined for any other datum.
 */
export function decodeCommitteeConfig(cbor: string): CommitteeConfig | undefined {
  try {
    const settings = constr(deserializeDatum<Json>(cbor), "a settings datum");
    if (settings.index !== 0 || settings.fields.length !== 3) return undefined;
    const config = constr(settings.fields[0], "a wallet config");
    if (config.index !== 0 || config.fields.length !== 2) return undefined;
    const members = list(config.fields[0], "members").map((m) => bytes(m, "a member"));
    const threshold = Number(int(config.fields[1], "threshold"));
    if (members.length === 0 || members.some((m) => !/^[0-9a-f]{56}$/.test(m))) return undefined;
    if (threshold < 1 || threshold > members.length) return undefined;
    return { members, threshold };
  } catch {
    return undefined;
  }
}
