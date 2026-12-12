# Tranche: milestone escrow for crowdfunds

Tranche lets a team raise money from backers, in ADA or in a native token such as a dollar stablecoin, without asking them to trust the team with all of it up front. Pledged funds stay locked in the script and are released one **tranche** per milestone. A milestone is released only when a **reviewer** approves it (a key, a script, or a contracts-library M-of-N smart wallet). Each released tranche **streams** to the creator through the contracts-library linear vesting contract. If the campaign misses its goal, is cancelled, or fails a milestone, backers burn their **share tokens** for a pro-rata refund of whatever has not been released.

Code: `on-chain/lib/tranche/` (logic and types), `on-chain/validators/campaign.ak` (the validator) and `on-chain/validators/campaign.test.ak` (tests).

## Actors

| Actor | Role |
|---|---|
| Creator | Launches a campaign; receives the released tranches; may cancel while fundraising; closes a finished campaign. |
| Backer | Places pledge orders; receives share tokens; refunds if the campaign fails. Share tokens are transferable bearer claims. |
| Reviewer | Approves or rejects milestones. Fixed per campaign at launch. |
| Batcher | Anyone. Folds pending pledge orders into a campaign. Permissionless: the validator pins every amount, so a batcher can neither steal nor misroute funds. The reference keeper (`off-chain/src/keeper.ts`) also sends Finalize and overdue Reject, the other transitions anyone may send. |
| Protocol admin | Controls the contracts-library Settings instance holding the protocol settings: pause flag, fee and limits. Changes go through Settings' propose → `apply_delay` → apply flow. |

## Assets

All tokens are minted under the Tranche policy, which is also the Tranche script hash (multivalidator).

| Token | Name | Supply |
|---|---|---|
| Campaign NFT | `"c" ++ campaign_id` | 1 per campaign. Minted at launch, burned at close. |
| Share token | `"s" ++ campaign_id` | 1 per pledged unit of the campaign's currency (one per lovelace, or one per micro-dollar). Minted by Batch, burned by Refund. |

`campaign_id` = the first 26 bytes of the seed transaction id ++ the seed output index as 2 bytes, big-endian (28 bytes). The seed UTxO is spent at launch, so an id cannot be reused.

## Parameters

`tranche(settings_policy, settings_token_name, vesting_hash)`

- `settings_policy`, `settings_token_name`: the contracts-library **Settings** instance that holds `TrancheSettings { params: TrancheParams }`. That instance uses the `settings_typed` validator, which requires a single-field record.
- `vesting_hash`: the contracts-library **linear vesting** reference validator. In `@contracts-library/meshjs` 0.2.0 its hash is `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1`.

`TrancheParams`:

| Field | Effect |
|---|---|
| `paused` | Blocks Launch and Batch only. |
| `fee_bps` | Fee on each released tranche. Copied into each campaign at launch. Launch rejects any value above **500 bps (5%)**, whatever Settings says. |
| `fee_address` | Where the fee goes. Copied into each campaign at launch. |
| `max_milestones` | Upper bound on milestones per campaign. |
| `min_pledge` | Smallest pledge a Batch accepts, counted in the smallest unit of the campaign's currency (lovelace for ADA). |

## Datums

Every UTxO at the script carries a `TrancheDatum`: either `Campaign(CampaignDatum)` or `Pledge(PledgeDatum)`.

### `CampaignDatum`

These fields are fixed at launch and **never change** (the terms):

| Field | Meaning |
|---|---|
| `campaign_id` | The campaign's id (see Assets). |
| `creator` | Credential that authorizes the creator's actions. |
| `creator_address` | The creator's address. |
| `reviewer` | `Authorizer { credential }` or `Committee { wallet_policy, wallet_token_name }`. |
| `currency_policy`, `currency_name` | The asset the campaign raises, pays out and refunds in. ADA is (`""`, `""`); otherwise one native token, such as a stablecoin, that is not under the Tranche policy. Every amount below counts in its smallest unit. |
| `goal` | Amount that must be raised by `deadline` for the campaign to become active. |
| `deadline` | End of fundraising (POSIX ms). |
| `milestones` | `[Milestone { bps, deadline }]`. Each `bps` is greater than 0 and they sum to 10 000. Each milestone's share of the goal is at least `min_tranche` (10 000 000 units: 10 ADA, or 10 dollars of a 6-decimal stablecoin), so an ADA tranche's vesting output stays above the ledger's min-UTxO even after the fee. Deadlines strictly increase, and the first one comes after `deadline`. |
| `stream_ms` | Vesting length of each released tranche. Must be greater than 0. |
| `fee_bps`, `fee_address` | The protocol fee, copied from Settings at launch. A later change to Settings never reprices or blocks a live campaign. |

These fields are state and change with the transitions below:

| Field | Meaning |
|---|---|
| `raised` | Total amount folded in by Batch. |
| `released` | Cumulative amount released to milestones, fee included. |
| `pool` | Amount still held for backers. |
| `shares` | Share tokens outstanding. |
| `status` | `Fundraising`, `Active { next }`, `Failed` or `Completed`. |

An ADA campaign's UTxO holds exactly `reserve + pool` lovelace plus its NFT. A token campaign's UTxO holds `reserve` lovelace, its NFT and `pool` of the token. `reserve` is the lovelace the creator locked at launch, at least `min_reserve` (5 ADA); this keeps the output above min-UTxO as the datum grows.

### `PledgeDatum`

`{ campaign_id, backer, backer_address, amount }`. The order UTxO holds at least `amount` of the campaign's currency. Everything else it holds (the ADA deposit covering the min-ADA of the share output, and anything above `amount`) goes back to the backer when the order is batched.

## State machine

```
            Launch
              │
              ▼
        Fundraising ──Batch──▶ Fundraising
         │       │
 Finalize│       │CreatorCancel / Finalize (goal missed)
 (goal met)      ▼
         │     Failed ──Refund──▶ Failed ──(shares = 0)──▶ Close
         ▼       ▲
     Active{0} ──Approve──▶ Active{1} … ──Approve (last)──▶ Completed ──▶ Close
         │                     │
         └────Reject───────────┴──▶ Failed
```

Every transition below spends exactly one campaign UTxO, identified by its NFT, and recreates it at output `out`. The recreated output must have the same address, an exact value, an exact inline datum and no reference script. Unless stated otherwise, nothing is minted under the Tranche policy.

| Transition | Who | Validity range | Other rules |
|---|---|---|---|
| **Launch** (mint) | creator (authorized; `creator_address` pays to `creator`) | upper bound ≤ `deadline` | Settings not paused. Seed spent. Exactly 1 NFT minted. Output `out` is at the Tranche script, holds only ADA (≥ `min_reserve`) + NFT, and carries a well-formed `Campaign` datum: a valid currency (ADA with an empty name, or a token not under the Tranche policy), zeroed state, status `Fundraising`, at most `max_milestones` milestones, and `fee_bps`/`fee_address` equal to Settings (fee ≤ 5%). |
| **Batch** | anyone | upper bound ≤ `deadline` | Status Fundraising, not paused. Every other input at the Tranche script is a pledge for this campaign with `amount ≥ min_pledge`. Backer outputs `backer_outs` are strictly ascending and none equals `out`. Pledge *i*'s backer output, at its `backer_address`, receives the order's value minus `amount` of the currency plus `amount` shares, with no datum and no reference script (either could make the shares unspendable at a script address). Minted exactly `Σ amount` shares. The campaign gains exactly `Σ amount`, and `raised`, `pool` and `shares` each grow by `Σ amount`. |
| **Finalize** | anyone | lower bound > `deadline` | Status Fundraising. Goes to `Active{0}` if `raised ≥ goal`, else `Failed`. Value unchanged. |
| **CreatorCancel** | creator | — | Status Fundraising, goes to `Failed`. |
| **Approve** | reviewer | upper bound ≤ `milestones[next].deadline`; upper − lower ≤ `max_approve_window` (1 hour); lower bound ≤ `start` ≤ upper bound | Status `Active{next}`. Settings is not read. `cumulative = raised × Σbps[0..=next] / 10 000` and `tranche = cumulative − released`. `fee = tranche × fee_bps / 10 000` (the campaign's own fee terms), paid to the campaign's `fee_address` at `fee_out` when it is positive. Output `vest_out` is at the vesting script (no stake credential) and holds exactly `tranche − fee` of the currency with inline `VestingDatum { beneficiary = locker = creator, [currency total], start, start + stream_ms, start + stream_ms + 1 }`. For an ADA campaign that is its whole value; a token stream also carries whatever lovelace the builder adds for min-UTxO, which goes to the creator with it. The fee output pays at least `fee` of the currency. The campaign loses exactly `tranche`, `released = cumulative` and `pool −= tranche`. Status goes to `Active{next+1}`, or `Completed` after the last milestone. |
| **Reject** | reviewer, or anyone once `milestones[next].deadline` has passed (lower bound > it) | — | Status `Active{next}`, goes to `Failed`. Value unchanged. |
| **Refund** | any share holder | — | Status Failed. Burns `s` shares of this campaign, with `0 < s ≤ shares`. `payout = pool × s / shares`, or `pool` if `s = shares`. The campaign loses exactly `payout`, `pool −= payout` and `shares −= s`. |
| **Close** | creator | — | `pool = 0` and either `Completed`, or `Failed` with `shares = 0`. Burns the NFT. The reserve returns to whoever builds the transaction (the creator). |
| **CancelPledge** | the pledge's `backer` | — | Spends a pledge order back to the backer. |
| **BatchPledge** | anyone | — | A pledge order may be spent only if its campaign's shares are minted in the same transaction (only Batch does that). |

The **Follow** mint redeemer authorizes share mints and burns and NFT burns only when a campaign input is spent. The campaign's spend handler then pins the exact amounts.

### Reviewer check

- `Authorizer { credential }`: `contracts_library/authorization.is_authorized`. A key credential must sign; a script credential must run as a withdraw-0.
- `Committee { wallet_policy, wallet_token_name }`: the transaction spends the smart-wallet UTxO holding that NFT at the wallet's script address, **with the wallet's `Spend` redeemer**. That path makes the library validator enforce the M-of-N signatures. The `Deposit` path does not, so it does not count.

## Invariants

Each invariant names the tests that cover it. Tests named `prop_…` are property tests: they run the validator on transactions built from random amounts, 100 cases per property on every `aiken check`.

1. **Value conservation.** The campaign holds `pool` of its currency on top of the `reserve` (in ADA, `reserve + pool` lovelace), and `pool = raised − released − refunded`. Every transition fixes the continuing value exactly.
   Tests: `batch_fails_when_campaign_is_underfunded`, `approve_fails_releasing_too_much`, `refund_fails_paying_more_than_share`, `prop_milestones_release_exactly_what_was_raised` (releasing every milestone pays out exactly what was raised, and keeping back 1 lovelace less is refused).
2. **Shares match the pledged amount.** Shares are minted 1:1 for each pledged unit of the currency, only by Batch, and burned only by Refund, so supply equals `shares`.
   Tests: `batch_fails_when_extra_shares_are_minted`, `refund_fails_without_burning`, `launch_fails_minting_shares_too`, `prop_batch_mints_one_share_per_pledged_lovelace`.
3. **Every release is authorized and bounded.** No tranche leaves without reviewer authorization before the milestone deadline, and each tranche is at most its milestone's share.
   Tests: `approve_fails_without_reviewer`, `approve_fails_after_milestone_deadline`, `committee_approve_fails_via_deposit_path`.
4. **Releases go to the creator through library vesting.** The beneficiary is the creator, the stream starts within an hour of the approval (it cannot be backdated), and the fee goes to the campaign's `fee_address`.
   Tests: `approve_fails_with_wrong_beneficiary`, `approve_fails_paying_tranche_to_someone_else`, `approve_fails_with_backdated_stream`, `approve_fails_with_a_window_reaching_into_the_past`, `approve_fails_without_fee`.
5. **Refunds are pro rata.** The last refund sweeps the remainder, so rounding never strands any of the pool.
   Tests: `refund_after_partial_release_is_pro_rata`, `refund_last_holder_sweeps_pool`, `approve_last_milestone_completes_with_exact_remainder`, `prop_refund_pays_exactly_the_pro_rata_share`, `prop_refunds_drain_the_pool_exactly_and_fairly` (any number of backers, in any order, empty the pool exactly, and each gets at least their share rounded down).
6. **Terms are immutable.** Every continuation datum is rebuilt from the old datum, and only the state fields change.
7. **Settings can never lock or reprice funds.** Only Launch and Batch read Settings. Approve, Cancel, Finalize, Reject, Refund and Close do not read it at all (`approve_ignores_later_settings_changes`).
8. **No double satisfaction.** One campaign input per transaction (`two_campaigns_in_one_tx_fail`). Backer outputs are distinct (`batch_fails_when_two_orders_share_an_output`). `vest_out`, `fee_out` and `out` are pairwise distinct.
9. **Fee cap.** A campaign's fee is at most 5% even if Settings is misconfigured (`launch_fails_when_settings_fee_exceeds_cap`, `prop_launch_respects_the_fee_cap`), and it is fixed for the campaign's life.
10. **Only the creator launches under their name** (`launch_fails_without_creator_signature`, `launch_fails_when_creator_address_is_someone_else`).
11. **The currency is never confused with ADA.** In a token campaign every check counts the token: an order holding ADA instead, a stream or fee paid in ADA, or a campaign keeping ADA where the token should be, is refused. The currency cannot be one of Tranche's own tokens.
   Tests: `usd_batch_fails_when_an_order_holds_ada_instead_of_dollars`, `usd_batch_fails_when_the_campaign_keeps_ada_instead_of_dollars`, `usd_approve_fails_when_the_tranche_streams_ada_instead_of_dollars`, `usd_approve_fails_when_the_stream_holds_another_token_too`, `usd_approve_fails_when_the_fee_is_paid_in_ada`, `usd_refund_fails_when_no_dollars_leave`, `launch_fails_with_its_own_share_policy_as_currency`, `launch_fails_with_ada_policy_and_a_token_name`.

## Trust assumptions and known limitations

- **Reviewer.** The reviewer is trusted to judge milestones honestly. A reviewer that disappears can only *fail* the campaign, through the deadline rule; it can never trap funds.
- **Protocol admin.** The admin controls Settings: the pause flag, the fee for *new* campaigns (capped at 5%), and `min_pledge`/`max_milestones`.
  - Changes wait `apply_delay`, which the Settings instance fixes at deployment.
  - Settings only gates new launches and batches. Pausing, repricing, or even closing Settings cannot block an approval, a rejection, a refund or a close of an existing campaign. At worst it stops fundraising, and those campaigns then fail and refund.
- **Released tranches cannot be clawed back.** A released tranche belongs to the creator. The library vesting contract only allows `Cancel` (by `locker` = creator) after `recovery_time`, so it gives no claw-back. Streaming smooths the payout over time; it does not reverse it.
- **Refunds are serialized.** They all go through the campaign UTxO, one refund per block per campaign. Pledges are not serialized: each order is its own UTxO and Batch folds many at once.
- **Batch size.** It is bounded by transaction size and execution units. Measured on preprod ([docs/TESTING_REPORT.md](../docs/TESTING_REPORT.md)): a batch of 8 orders uses 17.3% of the memory limit and, reading the validator from its reference script, 2.6 KB, so roughly 50 orders fit in one batch (about 30 when the validator is carried in the transaction). The reference batcher only takes orders holding nothing but ADA and the campaign's currency, so an order stuffed with junk tokens cannot block it.
- **Committee reviewers.** A committee is a contracts-library smart wallet plus a Settings instance holding its `WalletConfig { members, threshold }`. The validator only checks that the wallet is spent through `Spend`; the members and threshold are the library's. Tranche's off-chain code (`committee.ts`) launches committees **frozen**: the Settings' propose credential is a native script no transaction can satisfy, so the membership can never change. The admin key that set the committee up can still close the wallet or its Settings; that stops the committee from deciding, and the campaign then fails at its next review date and refunds. A committee launched by other code may not be frozen; the frontend reads the members and threshold from the chain and shows them.
- **Creator as reviewer.** Nothing stops a creator from naming themselves reviewer. Such a campaign is escrow with a refund on missed goals only, and the frontend must say so.
- **A stranded reserve.** Close after a failure needs every share refunded; if a holder never refunds, the 5 ADA reserve and their unclaimed part stay in the campaign.
- **Stream acceleration.** Within one transaction the creator may claim an older stream and, with the reviewer's signature, receive a new one whose output also serves as the old stream's continuation. This needs identical datums (same amount and start), only speeds up money already released to them, and needs the reviewer to sign.
- **Audit status.** The validator is unaudited hackathon code built on an unaudited pre-release library (contracts-library v0.2.0).
