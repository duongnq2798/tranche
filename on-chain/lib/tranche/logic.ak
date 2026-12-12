//// Tranche validation logic. `validators/campaign.ak` is a thin wrapper over
//// `validate_mint` and `validate_spend`. See `spec/tranche.md`.
////
//// One script (one policy, one address) holds every campaign and every pledge
//// order. A campaign UTxO is authenticated by its NFT (`"c" ++ campaign_id`),
//// which only the `Launch` path can mint. Its share tokens are
//// `"s" ++ campaign_id` under the same policy.

use aiken/collection/dict
use aiken/collection/list
use aiken/collection/pairs
use aiken/crypto.{ScriptHash}
use aiken/interval.{Finite}
use aiken/primitive/bytearray
use cardano/address.{Address, Script}
use cardano/assets.{AssetName, PolicyId, Assets, ada_asset_name, ada_policy_id}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction,
}
use contracts_library/authorization
use contracts_library/settings/utils.{get_settings_datum}
use contracts_library/smart_wallet/types as wallet
use contracts_library/vesting/types.{VestedAsset, VestingDatum} as vesting_types
use tranche/types.{
  Active, Approve, Authorizer, Batch, BatchPledge, Campaign, CampaignDatum,
  CancelPledge, Close, Committee, Completed, CreatorCancel, Failed, Finalize,
  Follow, Fundraising, Launch, Milestone, MintAction, Pledge, Refund, Reject,
  Reviewer, SpendAction, TrancheDatum, TrancheParams, TrancheSettings,
}

/// Milestone shares are expressed in basis points of the amount raised.
pub const bps_total = 10_000

/// Hard on-chain cap on the protocol fee (5%), whatever Settings says.
pub const max_fee_bps = 500

/// Smallest share of the goal a milestone may release (lovelace). Keeps every
/// tranche's vesting output above the ledger's min-UTxO, even after the fee.
pub const min_tranche = 10_000_000

/// Smallest lovelace reserve locked with the campaign NFT. Covers the min-UTxO
/// of the campaign output as its datum grows, since every continuation keeps
/// the reserve exactly.
pub const min_reserve = 5_000_000

/// Longest validity window an Approve may have (1 hour), so the vesting
/// stream's `start` is pinned close to the real time of approval.
pub const max_approve_window = 3_600_000

// ------------------------------------------------------------- identifiers

/// A campaign's id: the first 26 bytes of the seed transaction id followed by
/// the seed output index (2 bytes, big-endian). The seed is spent by `Launch`,
/// so an id can never be minted twice.
pub fn campaign_id_of(seed: OutputReference) -> ByteArray {
  bytearray.concat(
    bytearray.take(seed.transaction_id, 26),
    bytearray.from_int_big_endian(seed.output_index, 2),
  )
}

pub fn nft_name(campaign_id: ByteArray) -> AssetName {
  bytearray.concat("c", campaign_id)
}

pub fn share_name(campaign_id: ByteArray) -> AssetName {
  bytearray.concat("s", campaign_id)
}

// ------------------------------------------------------------------ helpers

/// The protocol settings, read from the contracts-library Settings reference
/// input. `settings_policy`/`settings_token_name` are validator parameters.
pub fn read_settings(
  tx: Transaction,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) -> TrancheParams {
  let datum = get_settings_datum(tx, settings_policy, settings_token_name)
  expect settings: TrancheSettings = datum.current
  settings.params
}

/// The finite lower bound of the validity range ("no earlier than").
pub fn lower_bound(tx: Transaction) -> Int {
  expect Finite(t) = tx.validity_range.lower_bound.bound_type
  t
}

/// The finite upper bound of the validity range ("no later than").
pub fn upper_bound(tx: Transaction) -> Int {
  expect Finite(t) = tx.validity_range.upper_bound.bound_type
  t
}

fn minted(tx: Transaction, policy: PolicyId) -> Pairs<AssetName, Int> {
  assets.tokens(tx.mint, policy) |> dict.to_pairs()
}

/// How much of the campaign's currency `value` holds.
pub fn amount_of(value: Assets, c: CampaignDatum) -> Int {
  assets.quantity_of(value, c.currency_policy, c.currency_name)
}

fn add_amount(value: Assets, c: CampaignDatum, delta: Int) -> Assets {
  assets.add(value, c.currency_policy, c.currency_name, delta)
}

pub fn is_ada(c: CampaignDatum) -> Bool {
  c.currency_policy == ada_policy_id
}

/// The currency is ADA (with the empty asset name) or a native token that is
/// not one of this script's own (campaign NFTs and share tokens).
pub fn currency_valid(c: CampaignDatum, policy: PolicyId) -> Bool {
  if is_ada(c) {
    c.currency_name == ada_asset_name
  } else {
    c.currency_policy != policy
  }
}

fn holds_campaign_nft(value: Assets, policy: PolicyId) -> Bool {
  assets.tokens(value, policy)
    |> dict.keys()
    |> list.any(fn(name) { bytearray.take(name, 1) == "c" })
}

fn is_campaign_input(input: Input, policy: PolicyId) -> Bool {
  input.output.address.payment_credential == Script(policy) && holds_campaign_nft(
    input.output.value,
    policy,
  )
}

fn strictly_ascending(xs: List<Int>) -> Bool {
  when xs is {
    [a, b, ..rest] -> a < b && strictly_ascending([b, ..rest])
    _ -> True
  }
}

/// Milestones are non-empty, each releases at least `min_tranche` of the
/// goal, their deadlines strictly increase after the fundraising deadline,
/// and the shares sum to exactly 100%.
pub fn milestones_valid(
  milestones: List<Milestone>,
  goal: Int,
  after: Int,
  acc_bps: Int,
) -> Bool {
  when milestones is {
    [] -> acc_bps == bps_total
    [m, ..rest] ->
      m.bps > 0 && goal * m.bps >= min_tranche * bps_total && m.deadline > after && milestones_valid(
        rest,
        goal,
        m.deadline,
        acc_bps + m.bps,
      )
  }
}

/// The datum a freshly launched campaign must carry. Its fee terms are the
/// ones Settings holds now.
pub fn launch_datum_valid(d: CampaignDatum, params: TrancheParams) -> Bool {
  let count = list.length(d.milestones)
  and {
    d.creator_address.payment_credential == d.creator,
    d.fee_bps == params.fee_bps,
    d.fee_address == params.fee_address,
    d.fee_bps >= 0,
    d.fee_bps <= max_fee_bps,
    d.goal > 0,
    d.stream_ms > 0,
    d.raised == 0,
    d.released == 0,
    d.pool == 0,
    d.shares == 0,
    d.status == Fundraising,
    count > 0,
    count <= params.max_milestones,
    milestones_valid(d.milestones, d.goal, d.deadline, 0),
  }
}

/// Basis points released once milestones `0..=k` are approved.
pub fn cumulative_bps(milestones: List<Milestone>, k: Int) -> Int {
  list.foldl(list.take(milestones, k + 1), 0, fn(m, acc) { acc + m.bps })
}

/// Has the reviewer approved this transaction?
pub fn reviewer_approves(reviewer: Reviewer, tx: Transaction) -> Bool {
  when reviewer is {
    Authorizer { credential } ->
      authorization.is_authorized(
        credential,
        tx.extra_signatories,
        tx.withdrawals,
      )
    Committee { wallet_policy, wallet_token_name } -> {
      // Only the wallet's `Spend` path enforces the M-of-N signatures; its
      // `Deposit` path does not, so the redeemer is checked explicitly.
      let spend_redeemer: Data = wallet.Spend
      list.any(
        tx.inputs,
        fn(input) {
          and {
            input.output.address.payment_credential == Script(wallet_policy),
            assets.quantity_of(
              input.output.value,
              wallet_policy,
              wallet_token_name,
            ) == 1,
            pairs.get_first(
              tx.redeemers,
              transaction.Spend(input.output_reference),
            ) == Some(spend_redeemer),
          }
        },
      )
    }
  }
}

/// The campaign continues at output `out_ix`: same address, exactly
/// `value`, inline datum exactly `datum`, no reference script.
fn continues(
  tx: Transaction,
  out_ix: Int,
  address: Address,
  value: Assets,
  datum: CampaignDatum,
) -> Bool {
  expect Some(output) = list.at(tx.outputs, out_ix)
  let expected: Data = Campaign(datum)
  and {
    output.address == address,
    output.value == value,
    output.datum == InlineDatum(expected),
    output.reference_script == None,
  }
}

// ------------------------------------------------------------------ minting

pub fn validate_mint(
  settings_policy: PolicyId,
  settings_token_name: AssetName,
  redeemer: MintAction,
  policy: PolicyId,
  tx: Transaction,
) -> Bool {
  when redeemer is {
    Launch { seed, out } -> {
      let params = read_settings(tx, settings_policy, settings_token_name)
      expect !params.paused
      expect list.any(tx.inputs, fn(i) { i.output_reference == seed })
      let id = campaign_id_of(seed)
      expect minted(tx, policy) == [Pair(nft_name(id), 1)]
      expect Some(output) = list.at(tx.outputs, out)
      expect InlineDatum(raw) = output.datum
      expect datum: TrancheDatum = raw
      expect Campaign(d) = datum
      and {
        output.address.payment_credential == Script(policy),
        assets.without_lovelace(output.value) == assets.from_asset(
          policy,
          nft_name(id),
          1,
        ),
        assets.lovelace_of(output.value) >= min_reserve,
        output.reference_script == None,
        d.campaign_id == id,
        currency_valid(d, policy),
        launch_datum_valid(d, params),
        authorization.is_authorized(
          d.creator,
          tx.extra_signatories,
          tx.withdrawals,
        ),
        upper_bound(tx) <= d.deadline,
      }
    }
    // Shares and NFT burns: the campaign's spend handler, which must run in
    // the same transaction, pins the exact amounts.
    Follow -> list.any(tx.inputs, fn(i) { is_campaign_input(i, policy) })
  }
}

// ----------------------------------------------------------------- spending

pub fn validate_spend(
  settings_policy: PolicyId,
  settings_token_name: AssetName,
  vesting_hash: ScriptHash,
  datum: TrancheDatum,
  redeemer: SpendAction,
  own_ref: OutputReference,
  tx: Transaction,
) -> Bool {
  expect Some(own) = transaction.find_input(tx.inputs, own_ref)
  expect Script(policy) = own.output.address.payment_credential
  when datum is {
    Pledge(p) ->
      when redeemer is {
        CancelPledge ->
          authorization.is_authorized(
            p.backer,
            tx.extra_signatories,
            tx.withdrawals,
          )
        // The campaign's `Batch` (which mints these shares) does the
        // accounting for every pledge it consumes.
        BatchPledge ->
          assets.quantity_of(tx.mint, policy, share_name(p.campaign_id)) > 0
        _ -> False
      }
    Campaign(c) ->
      validate_campaign(
        settings_policy,
        settings_token_name,
        vesting_hash,
        c,
        redeemer,
        own,
        policy,
        tx,
      )
  }
}

fn validate_campaign(
  settings_policy: PolicyId,
  settings_token_name: AssetName,
  vesting_hash: ScriptHash,
  c: CampaignDatum,
  redeemer: SpendAction,
  own: Input,
  policy: PolicyId,
  tx: Transaction,
) -> Bool {
  // Authentic campaign, and the only one in the transaction (no double
  // satisfaction between campaigns).
  expect assets.quantity_of(own.output.value, policy, nft_name(c.campaign_id)) == 1
  expect list.count(tx.inputs, fn(i) { is_campaign_input(i, policy) }) == 1
  let own_address = own.output.address
  let value = own.output.value
  let mint = minted(tx, policy)
  when redeemer is {
    Batch { out, backer_outs } -> {
      expect Fundraising = c.status
      let params = read_settings(tx, settings_policy, settings_token_name)
      expect !params.paused
      expect upper_bound(tx) <= c.deadline
      let pledges =
        list.filter(
          tx.inputs,
          fn(i) {
            i.output.address.payment_credential == Script(policy) && i.output_reference != own.output_reference
          },
        )
      expect pledges != []
      expect strictly_ascending(backer_outs)
      expect !list.has(backer_outs, out)
      let total =
        fold_pledges(
          pledges,
          backer_outs,
          tx.outputs,
          c,
          policy,
          params.min_pledge,
          0,
        )
      expect mint == [Pair(share_name(c.campaign_id), total)]
      continues(
        tx,
        out,
        own_address,
        add_amount(value, c, total),
        CampaignDatum {
          ..c,
          raised: c.raised + total,
          pool: c.pool + total,
          shares: c.shares + total,
        },
      )
    }

    Finalize { out } -> {
      expect Fundraising = c.status
      expect lower_bound(tx) > c.deadline
      expect mint == []
      let status =
        if c.raised >= c.goal {
          Active { next: 0 }
        } else {
          Failed
        }
      continues(tx, out, own_address, value, CampaignDatum { ..c, status })
    }

    CreatorCancel { out } -> {
      expect Fundraising = c.status
      expect
        authorization.is_authorized(
          c.creator,
          tx.extra_signatories,
          tx.withdrawals,
        )
      expect mint == []
      continues(tx, out, own_address, value, CampaignDatum { ..c, status: Failed })
    }

    Approve { out, vest_out, fee_out, start } -> {
      expect Active { next } = c.status
      expect Some(milestone) = list.at(c.milestones, next)
      expect reviewer_approves(c.reviewer, tx)
      let lower = lower_bound(tx)
      let upper = upper_bound(tx)
      expect upper <= milestone.deadline
      // A short window pins `start` to the time of approval: no backdating.
      expect upper - lower <= max_approve_window
      expect lower <= start && start <= upper
      expect mint == []
      expect vest_out != out && fee_out != out && vest_out != fee_out
      // The fee terms were fixed at launch; Settings is not read here, so no
      // Settings change can block or reprice a release.
      let cumulative =
        c.raised * cumulative_bps(c.milestones, next) / bps_total
      let tranche = cumulative - c.released
      let fee = tranche * c.fee_bps / bps_total
      let vested = tranche - fee
      expect tranche > 0 && vested > 0
      // The tranche streams to the creator through the contracts-library
      // linear vesting contract.
      let vesting_datum: Data =
        VestingDatum {
          beneficiary: c.creator,
          locker: c.creator,
          vesting: [
            VestedAsset {
              policy: c.currency_policy,
              name: c.currency_name,
              total: vested,
            },
          ],
          start_time: start,
          end_time: start + c.stream_ms,
          recovery_time: start + c.stream_ms + 1,
        }
      expect Some(vest) = list.at(tx.outputs, vest_out)
      expect vest.address == address.from_script(vesting_hash)
      // An ADA tranche is exactly the vested lovelace. A token tranche is
      // exactly the vested tokens, plus whatever ADA the builder adds so the
      // output meets the ledger's min-UTxO (it goes to the creator too).
      expect
        if is_ada(c) {
          vest.value == assets.from_lovelace(vested)
        } else {
          assets.without_lovelace(vest.value) == assets.from_asset(
            c.currency_policy,
            c.currency_name,
            vested,
          )
        }
      expect vest.datum == InlineDatum(vesting_datum)
      expect vest.reference_script == None
      expect fee_paid(tx, fee_out, c, fee)
      let last = next + 1 == list.length(c.milestones)
      continues(
        tx,
        out,
        own_address,
        add_amount(value, c, -tranche),
        CampaignDatum {
          ..c,
          released: cumulative,
          pool: c.pool - tranche,
          status: if last {
            Completed
          } else {
            Active { next: next + 1 }
          },
        },
      )
    }

    Reject { out } -> {
      expect Active { next } = c.status
      expect Some(milestone) = list.at(c.milestones, next)
      expect mint == []
      expect
        reviewer_approves(c.reviewer, tx) || lower_bound(tx) > milestone.deadline
      continues(tx, out, own_address, value, CampaignDatum { ..c, status: Failed })
    }

    Refund { out } -> {
      expect Failed = c.status
      expect [Pair(name, quantity)] = mint
      expect name == share_name(c.campaign_id)
      let burned = -quantity
      expect burned > 0 && burned <= c.shares
      // The last refund takes whatever is left, so rounding never strands
      // anything in the campaign.
      let payout =
        if burned == c.shares {
          c.pool
        } else {
          c.pool * burned / c.shares
        }
      continues(
        tx,
        out,
        own_address,
        add_amount(value, c, -payout),
        CampaignDatum { ..c, pool: c.pool - payout, shares: c.shares - burned },
      )
    }

    Close -> {
      expect
        authorization.is_authorized(
          c.creator,
          tx.extra_signatories,
          tx.withdrawals,
        )
      expect c.pool == 0
      expect
        when c.status is {
          Completed -> True
          Failed -> c.shares == 0
          _ -> False
        }
      mint == [Pair(nft_name(c.campaign_id), -1)]
    }

    CancelPledge | BatchPledge -> False
  }
}

/// No fee is due, or output `fee_out` pays at least `fee` of the campaign's
/// currency to its `fee_address`.
fn fee_paid(tx: Transaction, fee_out: Int, c: CampaignDatum, fee: Int) -> Bool {
  if fee == 0 {
    True
  } else {
    expect Some(output) = list.at(tx.outputs, fee_out)
    output.address == c.fee_address && amount_of(output.value, c) >= fee
  }
}

/// Check every pledge order consumed by a `Batch` and return the total pledged.
/// Order `i` must belong to this campaign, pledge at least `min_pledge`, and
/// its backer must receive, at output `outs[i]`, the order's value minus the
/// pledged amount of the campaign's currency, plus `amount` share tokens.
fn fold_pledges(
  inputs: List<Input>,
  outs: List<Int>,
  outputs: List<Output>,
  c: CampaignDatum,
  policy: PolicyId,
  min_pledge: Int,
  acc: Int,
) -> Int {
  when inputs is {
    [] -> {
      expect [] = outs
      acc
    }
    [input, ..rest_inputs] -> {
      expect [out_ix, ..rest_outs] = outs
      expect InlineDatum(raw) = input.output.datum
      expect datum: TrancheDatum = raw
      expect Pledge(p) = datum
      expect p.campaign_id == c.campaign_id
      expect p.amount > 0 && p.amount >= min_pledge
      expect amount_of(input.output.value, c) >= p.amount
      expect Some(output) = list.at(outputs, out_ix)
      let owed =
        input.output.value
          |> add_amount(c, -p.amount)
          |> assets.add(policy, share_name(c.campaign_id), p.amount)
      expect output.address == p.backer_address
      expect assets.match(output.value, owed, fn(have, want) { have >= want })
      // Nothing that could make the shares unspendable at a script address.
      expect output.datum == NoDatum
      expect output.reference_script == None
      fold_pledges(
        rest_inputs,
        rest_outs,
        outputs,
        c,
        policy,
        min_pledge,
        acc + p.amount,
      )
    }
  }
}
