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

import type { TrancheProvider } from "./contract.js";
import type { Reviewer } from "./datum.js";

/** "committee" in hex: the asset name of every committee's wallet NFT. */
export const COMMITTEE_TOKEN_NAME = "636f6d6d6974746565";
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
    applyDelay: input.applyDelay ?? 86_400_000,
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
