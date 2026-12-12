//// Tests for the Tranche validator: every transition has a passing case and
//// adversarial cases that must be rejected (`fail` tests). Fixtures build
//// whole transactions the way the off-chain builders do.

use aiken/collection/list
use aiken/fuzz
use aiken/interval
use aiken/primitive/bytearray
use cardano/address.{Address, Script, VerificationKey}
use cardano/assets.{add, from_asset, from_lovelace}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction, placeholder,
}
use campaign
use contracts_library/settings/types.{SettingsDatum} as settings_types
use contracts_library/smart_wallet/types as wallet
use contracts_library/vesting/types.{VestedAsset, VestingDatum} as vesting_types
use tranche/logic
use tranche/types.{
  Active, Approve, Authorizer, Batch, BatchPledge, Campaign, CampaignDatum,
  CancelPledge, Close, Committee, Completed, CreatorCancel, Failed, Finalize,
  Follow, Fundraising, Launch, Milestone, MintAction, Pledge, PledgeDatum,
  Refund, Reject, Reviewer, SpendAction, TrancheParams, TrancheSettings,
}

// ---------------------------------------------------------------- fixtures

const policy = #"7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a"

const settings_policy =
  #"5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e"

const settings_token = "settings"

const vesting_hash =
  #"22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1"

const wallet_policy = #"3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b"

const wallet_token = "committee"

const creator_key = #"c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1"

const reviewer_key = #"d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1"

const backer_a = #"a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1"

const backer_b = #"b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1"

const fee_key = #"f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1"

const mallory = #"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"

const deadline = 1_000_000

const m1_deadline = 2_000_000

const m2_deadline = 3_000_000

const stream = 100_000

const reserve = 5_000_000

const ada = 1_000_000

fn ref(byte: ByteArray, index: Int) -> OutputReference {
  OutputReference {
    transaction_id: bytearray.concat(
      byte,
      #"00000000000000000000000000000000000000000000000000000000000000",
    ),
    output_index: index,
  }
}

fn seed() -> OutputReference {
  ref(#"aa", 3)
}

fn cid() -> ByteArray {
  logic.campaign_id_of(seed())
}

fn nft() -> ByteArray {
  logic.nft_name(cid())
}

fn shares() -> ByteArray {
  logic.share_name(cid())
}

fn script_address() -> Address {
  address.from_script(policy)
}

fn key_address(key: ByteArray) -> Address {
  address.from_verification_key(key)
}

fn params(paused: Bool, fee_bps: Int) -> TrancheParams {
  TrancheParams {
    paused,
    fee_bps,
    fee_address: key_address(fee_key),
    max_milestones: 5,
    min_pledge: 2 * ada,
  }
}

fn settings_input_with(p: TrancheParams) -> Input {
  let current: Data = TrancheSettings { params: p }
  Input {
    output_reference: ref(#"5e", 0),
    output: Output {
      address: address.from_script(settings_policy),
      value: from_lovelace(2 * ada) |> add(settings_policy, settings_token, 1),
      datum: InlineDatum(SettingsDatum { current, next: None, next_apply: None }),
      reference_script: None,
    },
  }
}

fn settings_input(paused: Bool) -> Input {
  settings_input_with(params(paused, 200))
}

fn key_reviewer() -> Reviewer {
  Authorizer { credential: VerificationKey(reviewer_key) }
}

fn terms() -> CampaignDatum {
  CampaignDatum {
    campaign_id: cid(),
    creator: VerificationKey(creator_key),
    creator_address: key_address(creator_key),
    reviewer: key_reviewer(),
    currency_policy: #"",
    currency_name: #"",
    goal: 100 * ada,
    deadline,
    milestones: [
      Milestone { bps: 4_000, deadline: m1_deadline },
      Milestone { bps: 6_000, deadline: m2_deadline },
    ],
    stream_ms: stream,
    fee_bps: 200,
    fee_address: key_address(fee_key),
    raised: 0,
    released: 0,
    pool: 0,
    shares: 0,
    status: Fundraising,
  }
}

/// A campaign after `raised` lovelace was folded in.
fn funded(raised: Int, status) -> CampaignDatum {
  CampaignDatum { ..terms(), raised, pool: raised, shares: raised, status }
}

fn campaign_value(lovelace: Int) {
  from_lovelace(lovelace) |> add(policy, nft(), 1)
}

fn campaign_ref() -> OutputReference {
  ref(#"cc", 0)
}

/// The campaign UTxO: the ADA reserve, the NFT and the pool, held in the
/// campaign's currency.
fn campaign_output(d: CampaignDatum) -> Output {
  let datum: Data = Campaign(d)
  let value =
    if d.currency_policy == #"" {
      campaign_value(reserve + d.pool)
    } else {
      campaign_value(reserve) |> add(d.currency_policy, d.currency_name, d.pool)
    }
  Output {
    address: script_address(),
    value: value,
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

fn campaign_input(d: CampaignDatum) -> Input {
  Input { output_reference: campaign_ref(), output: campaign_output(d) }
}

fn wallet_input(key: ByteArray, index: Int) -> Input {
  Input {
    output_reference: ref(#"99", index),
    output: Output {
      address: key_address(key),
      value: from_lovelace(1_000 * ada),
      datum: transaction.NoDatum,
      reference_script: None,
    },
  }
}

fn pledge_datum(key: ByteArray, amount: Int) -> PledgeDatum {
  PledgeDatum {
    campaign_id: cid(),
    backer: VerificationKey(key),
    backer_address: key_address(key),
    amount,
  }
}

/// A pledge order: the pledge plus a 2 ADA deposit returned with the shares.
fn pledge_input_with(p: PledgeDatum, index: Int) -> Input {
  let datum: Data = Pledge(p)
  Input {
    output_reference: ref(#"bb", index),
    output: Output {
      address: script_address(),
      value: from_lovelace(p.amount + 2 * ada),
      datum: InlineDatum(datum),
      reference_script: None,
    },
  }
}

fn pledge_input(key: ByteArray, amount: Int, index: Int) -> Input {
  pledge_input_with(pledge_datum(key, amount), index)
}

/// What a backer receives when their order is batched.
fn share_output(key: ByteArray, amount: Int) -> Output {
  Output {
    address: key_address(key),
    value: from_lovelace(2 * ada) |> add(policy, shares(), amount),
    datum: transaction.NoDatum,
    reference_script: None,
  }
}

fn plain_output(addr: Address, lovelace: Int) -> Output {
  Output {
    address: addr,
    value: from_lovelace(lovelace),
    datum: transaction.NoDatum,
    reference_script: None,
  }
}

fn run_spend(d: CampaignDatum, redeemer: SpendAction, tx: Transaction) -> Bool {
  campaign.tranche.spend(
    settings_policy,
    settings_token,
    vesting_hash,
    Some(Campaign(d)),
    redeemer,
    campaign_ref(),
    tx,
  )
}

fn run_pledge(
  input: Input,
  p: PledgeDatum,
  redeemer: SpendAction,
  tx: Transaction,
) -> Bool {
  campaign.tranche.spend(
    settings_policy,
    settings_token,
    vesting_hash,
    Some(Pledge(p)),
    redeemer,
    input.output_reference,
    tx,
  )
}

fn run_mint(redeemer: MintAction, tx: Transaction) -> Bool {
  campaign.tranche.mint(
    settings_policy,
    settings_token,
    vesting_hash,
    redeemer,
    policy,
    tx,
  )
}

// ------------------------------------------------------------------ launch

fn launch_tx(d: CampaignDatum) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      Input { ..wallet_input(creator_key, 0), output_reference: seed() },
    ],
    reference_inputs: [settings_input(False)],
    outputs: [campaign_output(d)],
    mint: from_asset(policy, nft(), 1),
    extra_signatories: [creator_key],
    validity_range: interval.between(0, deadline - 1),
  }
}

fn launch(tx: Transaction) -> Bool {
  run_mint(Launch { seed: seed(), out: 0 }, tx)
}

test launch_ok() {
  launch(launch_tx(terms()))
}

test launch_fails_when_paused() fail {
  launch(Transaction { ..launch_tx(terms()), reference_inputs: [settings_input(True)] })
}

test launch_fails_without_seed() fail {
  launch(Transaction { ..launch_tx(terms()), inputs: [wallet_input(creator_key, 7)] })
}

test launch_fails_minting_two_nfts() fail {
  launch(Transaction { ..launch_tx(terms()), mint: from_asset(policy, nft(), 2) })
}

test launch_fails_minting_shares_too() fail {
  launch(
    Transaction {
      ..launch_tx(terms()),
      mint: from_asset(policy, nft(), 1) |> add(policy, shares(), 1_000),
    },
  )
}

test launch_fails_when_bps_do_not_sum_to_100_percent() fail {
  launch(
    launch_tx(
      CampaignDatum {
        ..terms(),
        milestones: [
          Milestone { bps: 4_000, deadline: m1_deadline },
          Milestone { bps: 5_000, deadline: m2_deadline },
        ],
      },
    ),
  )
}

test launch_fails_with_milestone_before_fundraising_deadline() fail {
  launch(
    launch_tx(
      CampaignDatum {
        ..terms(),
        milestones: [Milestone { bps: 10_000, deadline: deadline }],
      },
    ),
  )
}

test launch_fails_with_unordered_milestones() fail {
  launch(
    launch_tx(
      CampaignDatum {
        ..terms(),
        milestones: [
          Milestone { bps: 4_000, deadline: m2_deadline },
          Milestone { bps: 6_000, deadline: m1_deadline },
        ],
      },
    ),
  )
}

test launch_fails_with_prefilled_raised() fail {
  launch(launch_tx(CampaignDatum { ..terms(), raised: 50 * ada }))
}

test launch_fails_with_too_many_milestones() fail {
  let ms =
    [
      Milestone { bps: 1_000, deadline: 1_100_000 },
      Milestone { bps: 1_000, deadline: 1_200_000 },
      Milestone { bps: 1_000, deadline: 1_300_000 },
      Milestone { bps: 1_000, deadline: 1_400_000 },
      Milestone { bps: 1_000, deadline: 1_500_000 },
      Milestone { bps: 5_000, deadline: 1_600_000 },
    ]
  launch(launch_tx(CampaignDatum { ..terms(), milestones: ms }))
}

test launch_fails_after_deadline() fail {
  launch(
    Transaction {
      ..launch_tx(terms()),
      validity_range: interval.between(0, deadline + 1),
    },
  )
}

test launch_fails_with_wrong_campaign_id() fail {
  launch(launch_tx(CampaignDatum { ..terms(), campaign_id: "forged" }))
}

test launch_fails_with_extra_token_in_campaign() fail {
  let tx = launch_tx(terms())
  expect [o] = tx.outputs
  launch(
    Transaction {
      ..tx,
      outputs: [Output { ..o, value: add(o.value, policy, shares(), 1) }],
    },
  )
}

test launch_fails_without_creator_signature() fail {
  launch(Transaction { ..launch_tx(terms()), extra_signatories: [mallory] })
}

test launch_fails_when_creator_address_is_someone_else() fail {
  launch(launch_tx(CampaignDatum { ..terms(), creator_address: key_address(mallory) }))
}

test launch_fails_with_fee_terms_not_from_settings() fail {
  launch(launch_tx(CampaignDatum { ..terms(), fee_bps: 0 }))
}

test launch_fails_with_fee_address_not_from_settings() fail {
  launch(launch_tx(CampaignDatum { ..terms(), fee_address: key_address(mallory) }))
}

test launch_fails_when_settings_fee_exceeds_cap() fail {
  launch(
    Transaction {
      ..launch_tx(CampaignDatum { ..terms(), fee_bps: 600 }),
      reference_inputs: [settings_input_with(params(False, 600))],
    },
  )
}

test launch_fails_with_a_reserve_below_the_minimum() fail {
  let tx = launch_tx(terms())
  expect [o] = tx.outputs
  launch(
    Transaction {
      ..tx,
      outputs: [Output { ..o, value: from_lovelace(2 * ada) |> add(policy, nft(), 1) }],
    },
  )
}

/// 5% of a 100 ADA goal is 5 ADA: too small a tranche to stream.
test launch_fails_with_a_milestone_below_the_minimum_tranche() fail {
  launch(
    launch_tx(
      CampaignDatum {
        ..terms(),
        milestones: [
          Milestone { bps: 500, deadline: m1_deadline },
          Milestone { bps: 9_500, deadline: m2_deadline },
        ],
      },
    ),
  )
}

test launch_fails_with_zero_goal() fail {
  launch(launch_tx(CampaignDatum { ..terms(), goal: 0 }))
}

test launch_fails_with_zero_stream() fail {
  launch(launch_tx(CampaignDatum { ..terms(), stream_ms: 0 }))
}

test launch_fails_with_no_milestones() fail {
  launch(launch_tx(CampaignDatum { ..terms(), milestones: [] }))
}

// ------------------------------------------------------------------- batch

fn batched() -> CampaignDatum {
  CampaignDatum {
    ..terms(),
    raised: 70 * ada,
    pool: 70 * ada,
    shares: 70 * ada,
  }
}

fn batch_tx() -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      campaign_input(terms()),
      pledge_input(backer_a, 30 * ada, 1),
      pledge_input(backer_b, 40 * ada, 2),
    ],
    reference_inputs: [settings_input(False)],
    outputs: [
      campaign_output(batched()),
      share_output(backer_a, 30 * ada),
      share_output(backer_b, 40 * ada),
    ],
    mint: from_asset(policy, shares(), 70 * ada),
    validity_range: interval.between(0, deadline),
  }
}

fn batch_redeemer() -> SpendAction {
  Batch { out: 0, backer_outs: [1, 2] }
}

test batch_ok() {
  let tx = batch_tx()
  and {
    run_spend(terms(), batch_redeemer(), tx),
    run_mint(Follow, tx),
    run_pledge(
      pledge_input(backer_a, 30 * ada, 1),
      pledge_datum(backer_a, 30 * ada),
      BatchPledge,
      tx,
    ),
  }
}

test batch_fails_when_paused() fail {
  run_spend(
    terms(),
    batch_redeemer(),
    Transaction { ..batch_tx(), reference_inputs: [settings_input(True)] },
  )
}

test batch_fails_after_deadline() fail {
  run_spend(
    terms(),
    batch_redeemer(),
    Transaction {
      ..batch_tx(),
      validity_range: interval.between(0, deadline + 1),
    },
  )
}

/// Double satisfaction: two equal orders from the same backer, one output.
test batch_fails_when_two_orders_share_an_output() fail {
  let tx =
    Transaction {
      ..batch_tx(),
      inputs: [
        campaign_input(terms()),
        pledge_input(backer_a, 30 * ada, 1),
        pledge_input(backer_a, 30 * ada, 2),
      ],
      outputs: [
        campaign_output(
          CampaignDatum {
            ..terms(),
            raised: 60 * ada,
            pool: 60 * ada,
            shares: 60 * ada,
          },
        ),
        share_output(backer_a, 30 * ada),
      ],
      mint: from_asset(policy, shares(), 60 * ada),
    }
  run_spend(terms(), Batch { out: 0, backer_outs: [1, 1] }, tx)
}

test batch_fails_when_backer_is_short_changed() fail {
  let tx =
    Transaction {
      ..batch_tx(),
      outputs: [
        campaign_output(batched()),
        share_output(backer_a, 30 * ada),
        share_output(backer_b, 39 * ada),
        share_output(mallory, 1 * ada),
      ],
    }
  run_spend(terms(), batch_redeemer(), tx)
}

test batch_fails_when_shares_go_to_someone_else() fail {
  let tx =
    Transaction {
      ..batch_tx(),
      outputs: [
        campaign_output(batched()),
        share_output(backer_a, 30 * ada),
        share_output(mallory, 40 * ada),
      ],
    }
  run_spend(terms(), batch_redeemer(), tx)
}

test batch_fails_when_extra_shares_are_minted() fail {
  run_spend(
    terms(),
    batch_redeemer(),
    Transaction {
      ..batch_tx(),
      mint: from_asset(policy, shares(), 71 * ada),
    },
  )
}

test batch_fails_when_campaign_is_underfunded() fail {
  let tx = batch_tx()
  expect [o, ..rest] = tx.outputs
  run_spend(
    terms(),
    batch_redeemer(),
    Transaction {
      ..tx,
      outputs: [Output { ..o, value: campaign_value(reserve + 69 * ada) }, ..rest],
    },
  )
}

test batch_fails_when_raised_is_overstated() fail {
  let tx = batch_tx()
  expect [_, ..rest] = tx.outputs
  run_spend(
    terms(),
    batch_redeemer(),
    Transaction {
      ..tx,
      outputs: [
        campaign_output(CampaignDatum { ..batched(), raised: 700 * ada }),
        ..rest
      ],
    },
  )
}

test batch_fails_with_pledge_of_another_campaign() fail {
  let other = PledgeDatum { ..pledge_datum(backer_b, 40 * ada), campaign_id: "x" }
  run_spend(
    terms(),
    batch_redeemer(),
    Transaction {
      ..batch_tx(),
      inputs: [
        campaign_input(terms()),
        pledge_input(backer_a, 30 * ada, 1),
        pledge_input_with(other, 2),
      ],
    },
  )
}

test batch_fails_below_min_pledge() fail {
  let tx =
    Transaction {
      ..batch_tx(),
      inputs: [campaign_input(terms()), pledge_input(backer_a, 1 * ada, 1)],
      outputs: [
        campaign_output(
          CampaignDatum { ..terms(), raised: ada, pool: ada, shares: ada },
        ),
        share_output(backer_a, 1 * ada),
      ],
      mint: from_asset(policy, shares(), ada),
    }
  run_spend(terms(), Batch { out: 0, backer_outs: [1] }, tx)
}

test batch_fails_once_active() fail {
  let active = funded(100 * ada, Active { next: 0 })
  run_spend(
    active,
    batch_redeemer(),
    Transaction {
      ..batch_tx(),
      inputs: [
        campaign_input(active),
        pledge_input(backer_a, 30 * ada, 1),
        pledge_input(backer_b, 40 * ada, 2),
      ],
    },
  )
}

test pledge_batch_fails_without_share_mint() fail {
  run_pledge(
    pledge_input(backer_a, 30 * ada, 1),
    pledge_datum(backer_a, 30 * ada),
    BatchPledge,
    Transaction { ..batch_tx(), mint: assets.zero },
  )
}

/// A datum on the backer's output could make the shares unspendable when the
/// backer's address is a script.
test batch_fails_when_backer_output_carries_a_datum() fail {
  let tx = batch_tx()
  expect [c, a, b] = tx.outputs
  let junk: Data = 42
  run_spend(
    terms(),
    batch_redeemer(),
    Transaction { ..tx, outputs: [c, Output { ..a, datum: InlineDatum(junk) }, b] },
  )
}

test batch_fails_when_backer_outs_include_the_campaign_output() fail {
  run_spend(terms(), Batch { out: 0, backer_outs: [0, 1] }, batch_tx())
}

test batch_fails_with_fewer_backer_outputs_than_pledges() fail {
  run_spend(terms(), Batch { out: 0, backer_outs: [1] }, batch_tx())
}

test batch_fails_with_a_non_pledge_script_input() fail {
  let fake = Input { ..campaign_input(terms()), output_reference: ref(#"dd", 0) }
  let fake_no_nft =
    Input {
      ..fake,
      output: Output { ..fake.output, value: from_lovelace(30 * ada) },
    }
  let tx = batch_tx()
  expect [own, ..rest] = tx.inputs
  run_spend(terms(), batch_redeemer(), Transaction { ..tx, inputs: [own, fake_no_nft, ..rest] })
}

test follow_mint_fails_without_a_campaign_input() fail {
  run_mint(
    Follow,
    Transaction {
      ..batch_tx(),
      inputs: [pledge_input(backer_a, 30 * ada, 1)],
    },
  )
}

// ---------------------------------------------------------- pledge cancel

test pledge_cancel_by_backer_ok() {
  let input = pledge_input(backer_a, 30 * ada, 1)
  run_pledge(
    input,
    pledge_datum(backer_a, 30 * ada),
    CancelPledge,
    Transaction {
      ..placeholder,
      inputs: [input],
      extra_signatories: [backer_a],
    },
  )
}

test pledge_cancel_by_stranger_fails() fail {
  let input = pledge_input(backer_a, 30 * ada, 1)
  run_pledge(
    input,
    pledge_datum(backer_a, 30 * ada),
    CancelPledge,
    Transaction {
      ..placeholder,
      inputs: [input],
      extra_signatories: [mallory],
    },
  )
}

// ---------------------------------------------------------------- finalize

fn finalize_tx(before: CampaignDatum, after: CampaignDatum, from: Int) {
  Transaction {
    ..placeholder,
    inputs: [campaign_input(before)],
    outputs: [campaign_output(after)],
    validity_range: interval.between(from, from + 1_000),
  }
}

test finalize_goal_met_ok() {
  let before = funded(100 * ada, Fundraising)
  run_spend(
    before,
    Finalize { out: 0 },
    finalize_tx(before, funded(100 * ada, Active { next: 0 }), deadline + 1),
  )
}

test finalize_goal_missed_ok() {
  let before = funded(99 * ada, Fundraising)
  run_spend(
    before,
    Finalize { out: 0 },
    finalize_tx(before, funded(99 * ada, Failed), deadline + 1),
  )
}

test finalize_fails_claiming_active_when_goal_missed() fail {
  let before = funded(99 * ada, Fundraising)
  run_spend(
    before,
    Finalize { out: 0 },
    finalize_tx(before, funded(99 * ada, Active { next: 0 }), deadline + 1),
  )
}

test finalize_fails_before_deadline() fail {
  let before = funded(100 * ada, Fundraising)
  run_spend(
    before,
    Finalize { out: 0 },
    finalize_tx(before, funded(100 * ada, Active { next: 0 }), deadline),
  )
}

// ---------------------------------------------------------- creator cancel

test creator_cancel_ok() {
  let before = funded(50 * ada, Fundraising)
  let tx =
    Transaction {
      ..finalize_tx(before, funded(50 * ada, Failed), 0),
      extra_signatories: [creator_key],
    }
  run_spend(before, CreatorCancel { out: 0 }, tx)
}

test creator_cancel_by_stranger_fails() fail {
  let before = funded(50 * ada, Fundraising)
  let tx =
    Transaction {
      ..finalize_tx(before, funded(50 * ada, Failed), 0),
      extra_signatories: [mallory],
    }
  run_spend(before, CreatorCancel { out: 0 }, tx)
}

test creator_cancel_once_active_fails() fail {
  let before = funded(100 * ada, Active { next: 0 })
  let tx =
    Transaction {
      ..finalize_tx(before, funded(100 * ada, Failed), 0),
      extra_signatories: [creator_key],
    }
  run_spend(before, CreatorCancel { out: 0 }, tx)
}

test finalize_fails_minting_shares() fail {
  let before = funded(100 * ada, Fundraising)
  run_spend(
    before,
    Finalize { out: 0 },
    Transaction {
      ..finalize_tx(before, funded(100 * ada, Active { next: 0 }), deadline + 1),
      mint: from_asset(policy, shares(), 1),
    },
  )
}

test finalize_fails_adding_a_token_to_the_campaign() fail {
  let before = funded(100 * ada, Fundraising)
  let tx = finalize_tx(before, funded(100 * ada, Active { next: 0 }), deadline + 1)
  expect [o] = tx.outputs
  run_spend(
    before,
    Finalize { out: 0 },
    Transaction { ..tx, outputs: [Output { ..o, value: add(o.value, policy, shares(), 1) }] },
  )
}

test finalize_fails_moving_the_campaign_to_another_stake_key() fail {
  let before = funded(100 * ada, Fundraising)
  let tx = finalize_tx(before, funded(100 * ada, Active { next: 0 }), deadline + 1)
  expect [o] = tx.outputs
  run_spend(
    before,
    Finalize { out: 0 },
    Transaction {
      ..tx,
      outputs: [
        Output {
          ..o,
          address: address.with_delegation_key(o.address, mallory),
        },
      ],
    },
  )
}

// ----------------------------------------------------------------- approve

const approve_at = 1_500_000

fn vesting_output(total: Int, start: Int) -> Output {
  let datum: Data =
    VestingDatum {
      beneficiary: VerificationKey(creator_key),
      locker: VerificationKey(creator_key),
      vesting: [VestedAsset { policy: #"", name: #"", total }],
      start_time: start,
      end_time: start + stream,
      recovery_time: start + stream + 1,
    }
  Output {
    address: address.from_script(vesting_hash),
    value: from_lovelace(total),
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

/// Approve milestone 0 of a 100 ADA campaign: 40 ADA tranche, 2% fee.
fn approve_tx() -> Transaction {
  let before = funded(100 * ada, Active { next: 0 })
  Transaction {
    ..placeholder,
    inputs: [campaign_input(before)],
    reference_inputs: [settings_input(False)],
    outputs: [
      campaign_output(
        CampaignDatum {
          ..before,
          released: 40 * ada,
          pool: 60 * ada,
          status: Active { next: 1 },
        },
      ),
      vesting_output(39_200_000, approve_at),
      plain_output(key_address(fee_key), 800_000),
    ],
    extra_signatories: [reviewer_key],
    validity_range: interval.between(approve_at, approve_at + 1_000),
  }
}

fn approve_redeemer() -> SpendAction {
  Approve { out: 0, vest_out: 1, fee_out: 2, start: approve_at }
}

fn approve(tx: Transaction) -> Bool {
  run_spend(funded(100 * ada, Active { next: 0 }), approve_redeemer(), tx)
}

test approve_ok() {
  approve(approve_tx())
}

test approve_fails_without_reviewer() fail {
  approve(Transaction { ..approve_tx(), extra_signatories: [creator_key] })
}

test approve_fails_after_milestone_deadline() fail {
  approve(
    Transaction {
      ..approve_tx(),
      validity_range: interval.between(approve_at, m1_deadline + 1),
    },
  )
}

test approve_fails_with_backdated_stream() fail {
  let tx = approve_tx()
  expect [c, _, f] = tx.outputs
  run_spend(
    funded(100 * ada, Active { next: 0 }),
    Approve { out: 0, vest_out: 1, fee_out: 2, start: 0 },
    Transaction { ..tx, outputs: [c, vesting_output(39_200_000, 0), f] },
  )
}

test approve_fails_releasing_too_much() fail {
  let tx = approve_tx()
  expect [_, v, f] = tx.outputs
  let before = funded(100 * ada, Active { next: 0 })
  approve(
    Transaction {
      ..tx,
      outputs: [
        campaign_output(
          CampaignDatum {
            ..before,
            released: 40 * ada,
            pool: 50 * ada,
            status: Active { next: 1 },
          },
        ),
        v,
        f,
      ],
    },
  )
}

test approve_fails_paying_tranche_to_someone_else() fail {
  let tx = approve_tx()
  expect [c, _, f] = tx.outputs
  approve(
    Transaction {
      ..tx,
      outputs: [c, plain_output(key_address(mallory), 39_200_000), f],
    },
  )
}

test approve_fails_with_wrong_beneficiary() fail {
  let tx = approve_tx()
  expect [c, v, f] = tx.outputs
  let forged: Data =
    VestingDatum {
      beneficiary: VerificationKey(mallory),
      locker: VerificationKey(creator_key),
      vesting: [VestedAsset { policy: #"", name: #"", total: 39_200_000 }],
      start_time: approve_at,
      end_time: approve_at + stream,
      recovery_time: approve_at + stream + 1,
    }
  approve(Transaction { ..tx, outputs: [c, Output { ..v, datum: InlineDatum(forged) }, f] })
}

test approve_fails_without_fee() fail {
  let tx = approve_tx()
  expect [c, v, _] = tx.outputs
  approve(Transaction { ..tx, outputs: [c, v, plain_output(key_address(mallory), 800_000)] })
}

/// Approve does not read Settings: the fee fixed at launch applies, and a
/// paused, repriced or missing Settings instance cannot block a release.
test approve_ignores_later_settings_changes() {
  and {
    approve(
      Transaction {
        ..approve_tx(),
        reference_inputs: [settings_input_with(params(True, 600))],
      },
    ),
    approve(Transaction { ..approve_tx(), reference_inputs: [] }),
  }
}

/// A campaign whose first milestone is due long after `deadline`, so that
/// validity windows longer than an hour fit before it.
fn late_campaign() -> CampaignDatum {
  CampaignDatum {
    ..funded(100 * ada, Active { next: 0 }),
    milestones: [
      Milestone { bps: 4_000, deadline: 10_000_000 },
      Milestone { bps: 6_000, deadline: 20_000_000 },
    ],
  }
}

fn late_approve(from: Int, start: Int) -> Bool {
  let before = late_campaign()
  run_spend(
    before,
    Approve { out: 0, vest_out: 1, fee_out: 2, start },
    Transaction {
      ..placeholder,
      inputs: [campaign_input(before)],
      outputs: [
        campaign_output(
          CampaignDatum {
            ..before,
            released: 40 * ada,
            pool: 60 * ada,
            status: Active { next: 1 },
          },
        ),
        vesting_output(39_200_000, start),
        plain_output(key_address(fee_key), 800_000),
      ],
      extra_signatories: [reviewer_key],
      validity_range: interval.between(from, 5_000_000),
    },
  )
}

test approve_with_an_hour_long_window_ok() {
  late_approve(5_000_000 - 3_600_000, 1_400_000)
}

/// A window reaching far into the past would let `start` be backdated.
test approve_fails_with_a_window_reaching_into_the_past() fail {
  late_approve(0, 0)
}

test approve_fails_when_fee_output_is_the_vesting_output() fail {
  run_spend(
    funded(100 * ada, Active { next: 0 }),
    Approve { out: 0, vest_out: 1, fee_out: 1, start: approve_at },
    approve_tx(),
  )
}

test approve_fails_skipping_a_milestone() fail {
  let tx = approve_tx()
  expect [_, v, f] = tx.outputs
  let before = funded(100 * ada, Active { next: 0 })
  approve(
    Transaction {
      ..tx,
      outputs: [
        campaign_output(
          CampaignDatum {
            ..before,
            released: 40 * ada,
            pool: 60 * ada,
            status: Completed,
          },
        ),
        v,
        f,
      ],
    },
  )
}

test approve_fails_while_fundraising() fail {
  let before = funded(100 * ada, Fundraising)
  run_spend(
    before,
    approve_redeemer(),
    Transaction {
      ..approve_tx(),
      inputs: [campaign_input(before)],
    },
  )
}

test approve_fails_minting_anything() fail {
  approve(Transaction { ..approve_tx(), mint: from_asset(policy, shares(), 1) })
}

/// The last milestone sweeps the remainder: no lovelace is lost to rounding.
test approve_last_milestone_completes_with_exact_remainder() {
  let raised = 100_000_003
  // milestone 0 released floor(raised * 40%) = 40_000_001
  let before =
    CampaignDatum {
      ..funded(raised, Active { next: 1 }),
      released: 40_000_001,
      pool: raised - 40_000_001,
    }
  let tranche = raised - 40_000_001
  let fee = tranche * 200 / 10_000
  let start = m1_deadline + 10
  let tx =
    Transaction {
      ..placeholder,
      inputs: [campaign_input(before)],
      reference_inputs: [settings_input(False)],
      outputs: [
        campaign_output(
          CampaignDatum {
            ..before,
            released: raised,
            pool: 0,
            status: Completed,
          },
        ),
        vesting_output(tranche - fee, start),
        plain_output(key_address(fee_key), fee),
      ],
      extra_signatories: [reviewer_key],
      validity_range: interval.between(start, start + 1_000),
    }
  run_spend(before, Approve { out: 0, vest_out: 1, fee_out: 2, start }, tx)
}

// ------------------------------------------------- committee (smart wallet)

fn committee_campaign() -> CampaignDatum {
  CampaignDatum {
    ..funded(100 * ada, Active { next: 0 }),
    reviewer: Committee { wallet_policy, wallet_token_name: wallet_token },
  }
}

fn committee_tx(wallet_redeemer: Data) -> Transaction {
  let tx = approve_tx()
  let wallet_ref = ref(#"3b", 0)
  let before = committee_campaign()
  expect [_, v, f] = tx.outputs
  Transaction {
    ..tx,
    inputs: [
      campaign_input(before),
      Input {
        output_reference: wallet_ref,
        output: Output {
          address: address.from_script(wallet_policy),
          value: from_lovelace(5 * ada) |> add(wallet_policy, wallet_token, 1),
          datum: transaction.NoDatum,
          reference_script: None,
        },
      },
    ],
    outputs: [
      campaign_output(
        CampaignDatum {
          ..before,
          released: 40 * ada,
          pool: 60 * ada,
          status: Active { next: 1 },
        },
      ),
      v,
      f,
    ],
    extra_signatories: [],
    redeemers: [Pair(transaction.Spend(wallet_ref), wallet_redeemer)],
  }
}

test committee_approve_ok() {
  let spend: Data = wallet.Spend
  run_spend(committee_campaign(), approve_redeemer(), committee_tx(spend))
}

/// The wallet's Deposit path skips the M-of-N check, so it must not count.
test committee_approve_fails_via_deposit_path() fail {
  let deposit: Data = wallet.Deposit { out_ix: 3 }
  run_spend(committee_campaign(), approve_redeemer(), committee_tx(deposit))
}

// ------------------------------------------------------------------ reject

fn reject_tx(signer: ByteArray, from: Int) -> Transaction {
  let before = funded(100 * ada, Active { next: 0 })
  Transaction {
    ..placeholder,
    inputs: [campaign_input(before)],
    outputs: [campaign_output(funded(100 * ada, Failed))],
    extra_signatories: [signer],
    validity_range: interval.between(from, from + 1_000),
  }
}

test reject_by_reviewer_ok() {
  run_spend(
    funded(100 * ada, Active { next: 0 }),
    Reject { out: 0 },
    reject_tx(reviewer_key, approve_at),
  )
}

test reject_by_anyone_when_overdue_ok() {
  run_spend(
    funded(100 * ada, Active { next: 0 }),
    Reject { out: 0 },
    reject_tx(mallory, m1_deadline + 1),
  )
}

test reject_by_stranger_before_deadline_fails() fail {
  run_spend(
    funded(100 * ada, Active { next: 0 }),
    Reject { out: 0 },
    reject_tx(mallory, approve_at),
  )
}

// ------------------------------------------------------------------ refund

fn refund_tx(burn: Int, payout: Int) -> Transaction {
  let before = funded(100 * ada, Failed)
  Transaction {
    ..placeholder,
    inputs: [campaign_input(before)],
    outputs: [
      campaign_output(
        CampaignDatum {
          ..before,
          pool: before.pool - payout,
          shares: before.shares - burn,
        },
      ),
    ],
    mint: from_asset(policy, shares(), -burn),
  }
}

test refund_pro_rata_ok() {
  let tx = refund_tx(25 * ada, 25 * ada)
  run_spend(funded(100 * ada, Failed), Refund { out: 0 }, tx) && run_mint(
    Follow,
    tx,
  )
}

test refund_after_partial_release_is_pro_rata() {
  // 40% was released before the failure: 60 ADA left for 100 ADA of shares.
  let before =
    CampaignDatum {
      ..funded(100 * ada, Failed),
      released: 40 * ada,
      pool: 60 * ada,
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [campaign_input(before)],
      outputs: [
        campaign_output(
          CampaignDatum { ..before, pool: 45 * ada, shares: 75 * ada },
        ),
      ],
      mint: from_asset(policy, shares(), -25 * ada),
    }
  run_spend(before, Refund { out: 0 }, tx)
}

test refund_last_holder_sweeps_pool() {
  let before =
    CampaignDatum { ..funded(100 * ada, Failed), pool: 7, shares: 3 }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [campaign_input(before)],
      outputs: [campaign_output(CampaignDatum { ..before, pool: 0, shares: 0 })],
      mint: from_asset(policy, shares(), -3),
    }
  run_spend(before, Refund { out: 0 }, tx)
}

test refund_fails_paying_more_than_share() fail {
  run_spend(
    funded(100 * ada, Failed),
    Refund { out: 0 },
    refund_tx(25 * ada, 26 * ada),
  )
}

test refund_fails_without_burning() fail {
  let tx = refund_tx(25 * ada, 25 * ada)
  run_spend(
    funded(100 * ada, Failed),
    Refund { out: 0 },
    Transaction { ..tx, mint: assets.zero },
  )
}

test refund_fails_while_active() fail {
  let before = funded(100 * ada, Active { next: 0 })
  let tx = refund_tx(25 * ada, 25 * ada)
  run_spend(
    before,
    Refund { out: 0 },
    Transaction {
      ..tx,
      inputs: [campaign_input(before)],
      outputs: [
        campaign_output(
          CampaignDatum { ..before, pool: 75 * ada, shares: 75 * ada },
        ),
      ],
    },
  )
}

test refund_fails_burning_other_tokens() fail {
  let tx = refund_tx(25 * ada, 25 * ada)
  run_spend(
    funded(100 * ada, Failed),
    Refund { out: 0 },
    Transaction { ..tx, mint: from_asset(policy, "sOther", -25 * ada) },
  )
}

// ------------------------------------------------------------------- close

fn close_tx(d: CampaignDatum, signer: ByteArray) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [campaign_input(d)],
    mint: from_asset(policy, nft(), -1),
    extra_signatories: [signer],
  }
}

test close_completed_ok() {
  let d =
    CampaignDatum {
      ..funded(100 * ada, Completed),
      released: 100 * ada,
      pool: 0,
    }
  run_spend(d, Close, close_tx(d, creator_key))
}

test close_fails_with_shares_outstanding() fail {
  let d = CampaignDatum { ..funded(100 * ada, Failed), pool: 0 }
  run_spend(d, Close, close_tx(d, creator_key))
}

test close_fails_by_stranger() fail {
  let d =
    CampaignDatum {
      ..funded(100 * ada, Completed),
      released: 100 * ada,
      pool: 0,
    }
  run_spend(d, Close, close_tx(d, mallory))
}

test close_failed_after_all_refunds_ok() {
  let d = CampaignDatum { ..funded(100 * ada, Failed), pool: 0, shares: 0 }
  run_spend(d, Close, close_tx(d, creator_key))
}

test close_fails_without_burning_the_nft() fail {
  let d =
    CampaignDatum {
      ..funded(100 * ada, Completed),
      released: 100 * ada,
      pool: 0,
    }
  run_spend(d, Close, Transaction { ..close_tx(d, creator_key), mint: assets.zero })
}

test refund_fails_burning_more_than_outstanding() fail {
  let before = CampaignDatum { ..funded(100 * ada, Failed), shares: 10 }
  run_spend(
    before,
    Refund { out: 0 },
    Transaction {
      ..placeholder,
      inputs: [campaign_input(before)],
      outputs: [campaign_output(CampaignDatum { ..before, pool: 0, shares: -1 })],
      mint: from_asset(policy, shares(), -11),
    },
  )
}

// ---------------------------------------------------------- double campaign

/// Two campaigns in one transaction would let one continuation satisfy both.
test two_campaigns_in_one_tx_fail() fail {
  let before = funded(100 * ada, Active { next: 0 })
  let tx = reject_tx(reviewer_key, approve_at)
  run_spend(
    before,
    Reject { out: 0 },
    Transaction {
      ..tx,
      inputs: [
        campaign_input(before),
        Input { ..campaign_input(before), output_reference: ref(#"cd", 0) },
      ],
    },
  )
}

// ------------------------------------------------------------- unit checks

test campaign_id_is_28_bytes() {
  bytearray.length(cid()) == 28
}

test cumulative_bps_sums_prefix() {
  logic.cumulative_bps(terms().milestones, 0) == 4_000 && logic.cumulative_bps(
    terms().milestones,
    1,
  ) == 10_000
}

test status_constructors_are_distinct() {
  Fundraising != Failed
}

test script_credential_is_policy() {
  script_address().payment_credential == Script(policy)
}

// ------------------------------------------------------- property tests
//
// Each property drives the real validator with transactions built from
// random inputs (aiken-lang/fuzz; `aiken check` runs 100 cases per property
// by default, `--max-success` raises it). Where a property also shows that a
// greedy variant is refused, it picks a variant the validator answers with
// False, so one run checks both sides.

/// Refund transaction against any campaign state: burn `burn` shares, take
/// `payout` lovelace from the pool.
fn refund_against(before: CampaignDatum, burn: Int, payout: Int) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [campaign_input(before)],
    outputs: [
      campaign_output(
        CampaignDatum {
          ..before,
          pool: before.pool - payout,
          shares: before.shares - burn,
        },
      ),
    ],
    mint: from_asset(policy, shares(), -burn),
  }
}

/// A failed campaign: `outstanding` shares against a `pool` of at most that
/// much (approved tranches have already left).
fn failed_with(outstanding: Int, pool: Int) -> CampaignDatum {
  CampaignDatum {
    ..funded(outstanding, Failed),
    released: outstanding - pool,
    pool,
  }
}

/// What a refund of `burn` out of `outstanding` shares pays from `pool`.
fn pro_rata(pool: Int, outstanding: Int, burn: Int) -> Int {
  if burn == outstanding {
    pool
  } else {
    pool * burn / outstanding
  }
}

fn refund_case() -> Fuzzer<(Int, Int, Int)> {
  fuzz.and_then(
    fuzz.int_between(1, 10_000 * ada),
    fn(outstanding) {
      fuzz.and_then(
        fuzz.int_between(0, outstanding),
        fn(pool) {
          fuzz.map(
            fuzz.int_between(1, outstanding),
            fn(burn) { (outstanding, pool, burn) },
          )
        },
      )
    },
  )
}

test prop_refund_pays_exactly_the_pro_rata_share(case via refund_case()) {
  let (outstanding, pool, burn) = case
  let before = failed_with(outstanding, pool)
  let payout = pro_rata(pool, outstanding, burn)
  and {
    run_spend(before, Refund { out: 0 }, refund_against(before, burn, payout)),
    !run_spend(
      before,
      Refund { out: 0 },
      refund_against(before, burn, payout + 1),
    ),
    // Never more than the backer's proportion, unless they are the last.
    burn == outstanding || payout * outstanding <= pool * burn,
  }
}

/// Refund `burns` one after another, each through the validator. False as
/// soon as a step is refused or a backer is paid less than their share of the
/// starting pool, rounded down.
fn refund_all(
  before: CampaignDatum,
  burns: List<Int>,
  pool0: Int,
  shares0: Int,
) -> Bool {
  when burns is {
    [] -> before.pool == 0 && before.shares == 0
    [burn, ..rest] -> {
      let payout = pro_rata(before.pool, before.shares, burn)
      let tx = refund_against(before, burn, payout)
      and {
        run_spend(before, Refund { out: 0 }, tx),
        payout >= pool0 * burn / shares0,
        refund_all(
          CampaignDatum {
            ..before,
            pool: before.pool - payout,
            shares: before.shares - burn,
          },
          rest,
          pool0,
          shares0,
        ),
      }
    }
  }
}

fn refund_queue() -> Fuzzer<(List<Int>, Int)> {
  fuzz.and_then(
    fuzz.list_between(fuzz.int_between(1, 1_000 * ada), 1, 8),
    fn(burns) {
      let total = list.foldl(burns, 0, fn(b, acc) { acc + b })
      fuzz.map(fuzz.int_between(0, total), fn(pool) { (burns, pool) })
    },
  )
}

test prop_refunds_drain_the_pool_exactly_and_fairly(case via refund_queue()) {
  let (burns, pool) = case
  let outstanding = list.foldl(burns, 0, fn(b, acc) { acc + b })
  refund_all(failed_with(outstanding, pool), burns, pool, outstanding)
}

/// Milestones from random weights: shares in basis points that sum to
/// exactly 100%, deadlines a step apart after the fundraising deadline.
fn milestones_from(weights: List<Int>) -> List<Milestone> {
  let total = list.foldl(weights, 0, fn(w, acc) { acc + w })
  let count = list.length(weights)
  let head =
    list.foldl(
      list.take(weights, count - 1),
      0,
      fn(w, acc) { acc + w * 10_000 / total },
    )
  list.indexed_map(
    weights,
    fn(i, w) {
      let bps =
        if i == count - 1 {
          10_000 - head
        } else {
          w * 10_000 / total
        }
      Milestone { bps, deadline: deadline + ( i + 1 ) * 1_000_000 }
    },
  )
}

/// Approve every milestone in turn through the validator. Each step must be
/// accepted as built, and refused if the campaign keeps back 1 lovelace less
/// than it should. Returns whether every step behaved, the fees paid, and the
/// final state.
fn approve_all(before: CampaignDatum, fees: Int) -> (Bool, Int, CampaignDatum) {
  when before.status is {
    Active { next } -> {
      expect Some(milestone) = list.at(before.milestones, next)
      let cumulative =
        before.raised * logic.cumulative_bps(before.milestones, next) / 10_000
      let tranche = cumulative - before.released
      let fee = tranche * before.fee_bps / 10_000
      let start = milestone.deadline - 500_000
      let last = next + 1 == list.length(before.milestones)
      let after =
        CampaignDatum {
          ..before,
          released: cumulative,
          pool: before.pool - tranche,
          status: if last {
            Completed
          } else {
            Active { next: next + 1 }
          },
        }
      let tx_with =
        fn(kept: CampaignDatum) {
          Transaction {
            ..placeholder,
            inputs: [campaign_input(before)],
            outputs: [
              campaign_output(kept),
              vesting_output(tranche - fee, start),
              plain_output(key_address(fee_key), fee),
            ],
            extra_signatories: [reviewer_key],
            validity_range: interval.between(start, start + 1_000),
          }
        }
      let redeemer = Approve { out: 0, vest_out: 1, fee_out: 2, start }
      let ok = run_spend(before, redeemer, tx_with(after))
      let greedy =
        run_spend(
          before,
          redeemer,
          tx_with(CampaignDatum { ..after, pool: after.pool - 1 }),
        )
      if ok && !greedy {
        approve_all(after, fees + fee)
      } else {
        (False, fees, before)
      }
    }
    _ -> (True, fees, before)
  }
}

fn release_case() -> Fuzzer<(Int, List<Int>, Int)> {
  fuzz.tuple3(
    fuzz.int_between(100 * ada, 100_000 * ada),
    fuzz.list_between(fuzz.int_between(1, 10), 1, 5),
    fuzz.int_between(0, logic.max_fee_bps),
  )
}

test prop_milestones_release_exactly_what_was_raised(case via release_case()) {
  let (raised, weights, fee_bps) = case
  let start =
    CampaignDatum {
      ..funded(raised, Active { next: 0 }),
      milestones: milestones_from(weights),
      fee_bps,
    }
  let (accepted, fees, end) = approve_all(start, 0)
  and {
    accepted,
    end.status == Completed,
    end.released == raised,
    end.pool == 0,
    fees * 10_000 <= raised * logic.max_fee_bps,
  }
}

/// A distinct backer key for order `i`.
fn backer_key(i: Int) -> ByteArray {
  bytearray.push(#"a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2", i)
}

fn pledge_amounts() -> Fuzzer<List<Int>> {
  fuzz.list_between(fuzz.int_between(2 * ada, 1_000 * ada), 1, 6)
}

test prop_batch_mints_one_share_per_pledged_lovelace(
  amounts via pledge_amounts(),
) {
  let total = list.foldl(amounts, 0, fn(a, acc) { acc + a })
  let orders =
    list.indexed_map(amounts, fn(i, a) { pledge_input(backer_key(i), a, i + 1) })
  let receipts =
    list.indexed_map(amounts, fn(i, a) { share_output(backer_key(i), a) })
  let tx_with =
    fn(after: CampaignDatum) {
      Transaction {
        ..placeholder,
        inputs: [campaign_input(terms()), ..orders],
        reference_inputs: [settings_input(False)],
        outputs: [campaign_output(after), ..receipts],
        mint: from_asset(policy, shares(), total),
        validity_range: interval.between(0, deadline),
      }
    }
  let redeemer =
    Batch { out: 0, backer_outs: list.indexed_map(amounts, fn(i, _) { i + 1 }) }
  let after =
    CampaignDatum { ..terms(), raised: total, pool: total, shares: total }
  let tx = tx_with(after)
  and {
    run_spend(terms(), redeemer, tx),
    run_mint(Follow, tx),
    !run_spend(
      terms(),
      redeemer,
      tx_with(CampaignDatum { ..after, raised: total + 1 }),
    ),
  }
}

fn any_fee() -> Fuzzer<Int> {
  fuzz.int_between(0, 2_000)
}

test prop_launch_respects_the_fee_cap(fee_bps via any_fee()) {
  let d = CampaignDatum { ..terms(), fee_bps }
  let tx =
    Transaction {
      ..launch_tx(d),
      reference_inputs: [settings_input_with(params(False, fee_bps))],
    }
  launch(tx) == ( fee_bps <= logic.max_fee_bps )
}

// ------------------------------------------------- a campaign in a stablecoin
//
// The same rules hold when a campaign raises a native token (here a 6-decimal
// test dollar): every amount counts in that token, and the ADA that outputs
// need to exist is never mistaken for it.

const usd_policy = #"5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d5d"

const usd_name = "tUSDM"

/// One dollar in the token's smallest unit.
const usd = 1_000_000

fn usd_terms() -> CampaignDatum {
  CampaignDatum {
    ..terms(),
    currency_policy: usd_policy,
    currency_name: usd_name,
    goal: 100 * usd,
  }
}

fn usd_funded(raised: Int, status) -> CampaignDatum {
  CampaignDatum { ..usd_terms(), raised, pool: raised, shares: raised, status }
}

/// A pledge order of `amount` dollars plus its 2 ADA deposit.
fn usd_pledge_input(key: ByteArray, amount: Int, index: Int) -> Input {
  let datum: Data = Pledge(pledge_datum(key, amount))
  Input {
    output_reference: ref(#"bb", index),
    output: Output {
      address: script_address(),
      value: from_lovelace(2 * ada) |> add(usd_policy, usd_name, amount),
      datum: InlineDatum(datum),
      reference_script: None,
    },
  }
}

fn usd_output(addr: Address, lovelace: Int, amount: Int) -> Output {
  Output {
    address: addr,
    value: from_lovelace(lovelace) |> add(usd_policy, usd_name, amount),
    datum: transaction.NoDatum,
    reference_script: None,
  }
}

test usd_launch_ok() {
  launch(launch_tx(usd_terms()))
}

test launch_fails_with_its_own_share_policy_as_currency() fail {
  launch(
    launch_tx(
      CampaignDatum { ..usd_terms(), currency_policy: policy, currency_name: shares() },
    ),
  )
}

test launch_fails_with_ada_policy_and_a_token_name() fail {
  launch(launch_tx(CampaignDatum { ..terms(), currency_name: "ADA" }))
}

fn usd_batch_tx(a: Input, b: Input) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [campaign_input(usd_terms()), a, b],
    reference_inputs: [settings_input(False)],
    outputs: [
      campaign_output(
        CampaignDatum {
          ..usd_terms(),
          raised: 70 * usd,
          pool: 70 * usd,
          shares: 70 * usd,
        },
      ),
      share_output(backer_a, 30 * usd),
      share_output(backer_b, 40 * usd),
    ],
    mint: from_asset(policy, shares(), 70 * usd),
    validity_range: interval.between(0, deadline),
  }
}

test usd_batch_ok() {
  let tx =
    usd_batch_tx(
      usd_pledge_input(backer_a, 30 * usd, 1),
      usd_pledge_input(backer_b, 40 * usd, 2),
    )
  run_spend(usd_terms(), batch_redeemer(), tx) && run_mint(Follow, tx)
}

test usd_batch_fails_when_an_order_holds_ada_instead_of_dollars() fail {
  // The order says 30 dollars but holds 30 ADA: lovelace is not the currency.
  let tx =
    usd_batch_tx(
      pledge_input(backer_a, 30 * usd, 1),
      usd_pledge_input(backer_b, 40 * usd, 2),
    )
  run_spend(usd_terms(), batch_redeemer(), tx)
}

test usd_batch_fails_when_the_campaign_keeps_ada_instead_of_dollars() fail {
  let before = usd_terms()
  let after =
    CampaignDatum { ..before, raised: 70 * usd, pool: 70 * usd, shares: 70 * usd }
  let datum: Data = Campaign(after)
  let tx =
    Transaction {
      ..usd_batch_tx(
        usd_pledge_input(backer_a, 30 * usd, 1),
        usd_pledge_input(backer_b, 40 * usd, 2),
      ),
      outputs: [
        Output {
          address: script_address(),
          value: campaign_value(reserve + 70 * ada),
          datum: InlineDatum(datum),
          reference_script: None,
        },
        share_output(backer_a, 30 * usd),
        share_output(backer_b, 40 * usd),
      ],
    }
  run_spend(before, batch_redeemer(), tx)
}

fn usd_vesting_output(vest_value) -> Output {
  let datum: Data =
    VestingDatum {
      beneficiary: VerificationKey(creator_key),
      locker: VerificationKey(creator_key),
      vesting: [VestedAsset { policy: usd_policy, name: usd_name, total: 39_200_000 }],
      start_time: approve_at,
      end_time: approve_at + stream,
      recovery_time: approve_at + stream + 1,
    }
  Output {
    address: address.from_script(vesting_hash),
    value: vest_value,
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

/// Approve milestone 0 of a 100 dollar campaign: a 40 dollar tranche, 2% fee,
/// with the min-UTxO ADA of the new outputs paid by whoever builds it.
fn usd_approve_tx(vest: Output, fee: Output) -> Transaction {
  let before = usd_funded(100 * usd, Active { next: 0 })
  Transaction {
    ..placeholder,
    inputs: [campaign_input(before)],
    reference_inputs: [settings_input(False)],
    outputs: [
      campaign_output(
        CampaignDatum {
          ..before,
          released: 40 * usd,
          pool: 60 * usd,
          status: Active { next: 1 },
        },
      ),
      vest,
      fee,
    ],
    extra_signatories: [reviewer_key],
    validity_range: interval.between(approve_at, approve_at + 1_000),
  }
}

fn usd_approve(tx: Transaction) -> Bool {
  run_spend(usd_funded(100 * usd, Active { next: 0 }), approve_redeemer(), tx)
}

test usd_approve_ok() {
  usd_approve(
    usd_approve_tx(
      usd_vesting_output(from_lovelace(1_500_000) |> add(usd_policy, usd_name, 39_200_000)),
      usd_output(key_address(fee_key), 1_200_000, 800_000),
    ),
  )
}

test usd_approve_fails_when_the_tranche_streams_ada_instead_of_dollars() fail {
  usd_approve(
    usd_approve_tx(
      usd_vesting_output(from_lovelace(39_200_000)),
      usd_output(key_address(fee_key), 1_200_000, 800_000),
    ),
  )
}

test usd_approve_fails_when_the_stream_holds_another_token_too() fail {
  usd_approve(
    usd_approve_tx(
      usd_vesting_output(
        from_lovelace(1_500_000)
          |> add(usd_policy, usd_name, 39_200_000)
          |> add(wallet_policy, "x", 1),
      ),
      usd_output(key_address(fee_key), 1_200_000, 800_000),
    ),
  )
}

test usd_approve_fails_when_the_fee_is_paid_in_ada() fail {
  usd_approve(
    usd_approve_tx(
      usd_vesting_output(from_lovelace(1_500_000) |> add(usd_policy, usd_name, 39_200_000)),
      plain_output(key_address(fee_key), 800_000),
    ),
  )
}

test usd_refund_pro_rata_ok() {
  let before = usd_funded(100 * usd, Failed)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [campaign_input(before)],
      outputs: [
        campaign_output(
          CampaignDatum { ..before, pool: 75 * usd, shares: 75 * usd },
        ),
      ],
      mint: from_asset(policy, shares(), -25 * usd),
    }
  run_spend(before, Refund { out: 0 }, tx) && run_mint(Follow, tx)
}

test usd_refund_fails_when_no_dollars_leave() fail {
  let before = usd_funded(100 * usd, Failed)
  let after = CampaignDatum { ..before, pool: 75 * usd, shares: 75 * usd }
  let datum: Data = Campaign(after)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [campaign_input(before)],
      outputs: [
        Output {
          address: script_address(),
          value: campaign_value(reserve) |> add(usd_policy, usd_name, 100 * usd),
          datum: InlineDatum(datum),
          reference_script: None,
        },
      ],
      mint: from_asset(policy, shares(), -25 * usd),
    }
  run_spend(before, Refund { out: 0 }, tx)
}
