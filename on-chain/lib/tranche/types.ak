//// On-chain types for Tranche: milestone escrow for crowdfunds.
//// See `spec/tranche.md` for the state machine and invariants.

use cardano/address.{Address, Credential}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{OutputReference}

/// One milestone of a campaign. `bps` is the share of the raised amount it
/// releases (basis points; all milestones sum to 10_000). `deadline` (POSIX ms)
/// is the last moment the reviewer may approve it; after it passes, anyone can
/// fail the campaign.
pub type Milestone {
  bps: Int,
  deadline: Int,
}

/// Who approves (or rejects) milestones.
pub type Reviewer {
  /// A key (by signature) or a script (by withdraw-0), checked with the
  /// contracts-library `authorization.is_authorized`. Any library role holder
  /// (a DAO effect, a multisig script, ...) fits here.
  Authorizer { credential: Credential }
  /// A contracts-library smart wallet (M-of-N committee). Approval requires
  /// spending the wallet UTxO that holds `wallet_token_name` under
  /// `wallet_policy` with the wallet's own `Spend` redeemer, so the library
  /// validator enforces the M-of-N signatures and the wallet's continuation.
  Committee { wallet_policy: PolicyId, wallet_token_name: AssetName }
}

pub type Status {
  /// Accepting pledges until `deadline`.
  Fundraising
  /// Goal met; milestone `next` is the next one to approve.
  Active { next: Int }
  /// Unfunded, cancelled, or a milestone failed: share holders refund pro rata.
  Failed
  /// Every milestone was approved and released.
  Completed
}

/// The state of one campaign. It lives in the UTxO holding the campaign NFT
/// (`"c" ++ campaign_id` under this script's policy). The terms (everything but
/// `raised`, `released`, `pool`, `shares` and `status`) never change.
pub type CampaignDatum {
  campaign_id: ByteArray,
  creator: Credential,
  creator_address: Address,
  reviewer: Reviewer,
  /// The asset the campaign raises, pays out and refunds in, fixed at launch:
  /// ADA (`""`, `""`) or one native token such as a stablecoin. Every amount
  /// below counts in its smallest unit.
  currency_policy: PolicyId,
  currency_name: AssetName,
  /// Amount the campaign must raise by `deadline` to become active.
  goal: Int,
  /// End of fundraising (POSIX ms).
  deadline: Int,
  milestones: List<Milestone>,
  /// How long each released tranche streams to the creator through the
  /// contracts-library linear vesting contract (ms).
  stream_ms: Int,
  /// Protocol fee on each released tranche (basis points), copied from
  /// Settings at launch: changing Settings never changes a live campaign.
  fee_bps: Int,
  /// Where that fee goes, copied from Settings at launch.
  fee_address: Address,
  /// Amount pledged and folded in (only grows while fundraising).
  raised: Int,
  /// Amount released to milestones so far (fees included).
  released: Int,
  /// Amount still held for backers: `raised - released - refunded`.
  pool: Int,
  /// Share tokens outstanding (`"s" ++ campaign_id`).
  shares: Int,
  status: Status,
}

/// A backer's pledge order, waiting to be batched into its campaign. The UTxO
/// holds at least `amount` of the campaign's currency; whatever else it holds
/// (the ADA deposit included) returns to the backer with the share tokens.
pub type PledgeDatum {
  campaign_id: ByteArray,
  /// May cancel the order while it is not yet batched.
  backer: Credential,
  /// Receives the share tokens (and the deposit) when the order is batched.
  backer_address: Address,
  amount: Int,
}

/// Every UTxO at the Tranche script carries one of these.
pub type TrancheDatum {
  Campaign(CampaignDatum)
  Pledge(PledgeDatum)
}

/// Mint redeemer.
pub type MintAction {
  /// Create a campaign: spend `seed`, mint its NFT, lock it at output `out`.
  Launch { seed: OutputReference, out: Int }
  /// Mint or burn share tokens, or burn the NFT. The campaign's spend handler
  /// (which must run in the same transaction) checks the exact amounts.
  Follow
}

/// Spend redeemer.
pub type SpendAction {
  /// Fold the pledge orders spent in this transaction into the campaign.
  /// `out` is the campaign continuation; `backer_outs[i]` receives the shares
  /// for the i-th pledge input (in transaction input order).
  Batch { out: Int, backer_outs: List<Int> }
  /// After the deadline: Active if the goal was met, else Failed.
  Finalize { out: Int }
  /// The creator calls the campaign off while fundraising.
  CreatorCancel { out: Int }
  /// The reviewer approves the next milestone; its tranche goes to linear
  /// vesting (output `vest_out`) starting at `start`, the protocol fee to
  /// `fee_out`.
  Approve { out: Int, vest_out: Int, fee_out: Int, start: Int }
  /// The reviewer rejects the next milestone, or anyone once it is overdue.
  Reject { out: Int }
  /// Burn share tokens for a pro-rata share of the pool (Failed only).
  Refund { out: Int }
  /// Retire a finished campaign and burn its NFT (creator only).
  Close
  /// Pledge order: the backer withdraws it.
  CancelPledge
  /// Pledge order: consumed by its campaign's `Batch`.
  BatchPledge
}

/// The protocol-wide settings held by the contracts-library Settings instance.
/// The library's `settings_typed` validator accepts only `Constr(0, [_])`
/// values, hence the single-field wrapper.
pub type TrancheSettings {
  params: TrancheParams,
}

pub type TrancheParams {
  /// Blocks new campaigns and pledge batching. Never blocks refunds,
  /// cancellations, approvals or rejections.
  paused: Bool,
  /// Protocol fee on each released tranche, in basis points.
  fee_bps: Int,
  fee_address: Address,
  max_milestones: Int,
  /// Smallest pledge a batch accepts, in the smallest unit of the campaign's
  /// currency (lovelace for ADA, micro-dollars for a 6-decimal stablecoin).
  min_pledge: Int,
}
