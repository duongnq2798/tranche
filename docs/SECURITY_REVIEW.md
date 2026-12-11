# Security review

**Status:** internal review only. Tranche has **not** been audited by an outside firm, and it builds on contracts-library v0.2.0, which is pre-release and also unaudited. It runs on preprod with test ADA. It should not hold real funds before an external audit.

This document records:
- what was reviewed and how;
- the problems found, how each was fixed, and the test that now guards it;
- the limits that remain by design.

## Scope

| In scope | Files |
|---|---|
| Validator | `on-chain/validators/campaign.ak`, `on-chain/lib/tranche/logic.ak`, `on-chain/lib/tranche/types.ak` |
| Transaction builders | `off-chain/src/tranche.ts`, `off-chain/src/settings.ts`, `off-chain/src/metadata.ts` |
| Web app server | `frontend/src/app/api/chain/route.ts` (chain proxy), `frontend/src/server/*` |

Out of scope: the contracts-library validators themselves (Settings, linear vesting, smart wallet), which Tranche uses as published.

## Method

1. **Specification first.** `spec/tranche.md` states every transition, who may run it, its time bounds and its exact outputs, plus ten invariants. The validator was reviewed line by line against it.
2. **Attacker per role.** For each actor (creator, backer, reviewer, batcher, protocol admin, a stranger), we asked what they could steal, lock, misroute or reprice, alone or with one other actor.
3. **A failing test for every rule.** Each rule in the spec has a test that builds a transaction breaking only that rule and expects the validator to fail. There are 92 Aiken tests; most are of this kind.
4. **End to end on a real ledger.** The devnet test runs two full campaigns (one completes, one fails and refunds) through the real ledger and the real library contracts, including refused actions (a creator approving their own milestone, a stranger cancelling someone's pledge, a stranger rejecting before the deadline).

## Findings and fixes

The review confirmed seven problems in the first version of the validator. All were fixed in commit `5fd0ae6` before deploying to preprod.

| # | Severity | Problem | Fix | Guarded by |
|---|---|---|---|---|
| 1 | High | **A stream could be backdated.** Approve did not bound its validity range, so a reviewer could start a vesting stream far in the past, and the whole tranche would be claimable at once instead of streaming. | The approval's validity window is at most 1 hour, and the stream's start must fall inside it. | `approve_fails_with_backdated_stream`, `approve_fails_with_a_window_reaching_into_the_past`, `approve_with_an_hour_long_window_ok` |
| 2 | High | **A Settings change could block or reprice live campaigns.** Approve read the fee from Settings, so a fee change, a pause, or a broken Settings UTxO would change or stop releases of money already raised. | The fee and fee address are copied into each campaign at launch, and Approve no longer reads Settings. Launch checks that they match Settings. | `approve_ignores_later_settings_changes`, `launch_fails_with_fee_terms_not_from_settings`, `launch_fails_with_fee_address_not_from_settings` |
| 3 | Medium | **Anyone could launch under someone else's name.** Launch did not require the creator to sign, and did not tie `creator_address` to the creator. | Launch requires the creator's authorization, and `creator_address` must pay to the creator's credential. | `launch_fails_without_creator_signature`, `launch_fails_when_creator_address_is_someone_else` |
| 4 | Medium | **A tiny reserve could make a campaign unspendable.** The campaign UTxO's datum grows; with too little ADA beside it, a later transition falls under the ledger's min-UTxO and can never be built. | Launch requires a reserve of at least 5 ADA. | `launch_fails_with_a_reserve_below_the_minimum` |
| 5 | Medium | **A tiny milestone could never be released.** If a milestone's share minus the fee fell under min-UTxO, its vesting output could not exist, so Approve could never succeed. | Every milestone must release at least 10 ADA of the goal. | `launch_fails_with_a_milestone_below_the_minimum_tranche` |
| 6 | Medium | **Shares could be sent where they can never be spent.** Batch did not stop a backer output from carrying a datum or a reference script; at a script address, that could make the shares unspendable. | Backer outputs must have no datum and no reference script. | `batch_fails_when_backer_output_carries_a_datum`, `batch_fails_when_backer_outs_include_the_campaign_output` |
| 7 | Low | **One junk order could stall batching.** An order stuffed with many tokens makes a batch too large to build, which blocks the honest orders behind it. | The reference batcher only takes ADA-only orders; anyone can still batch the others separately. The CLI also warns when a creator names themselves reviewer. | Off-chain builder; spec "Batch size" |

## Invariants and their tests

The spec lists ten invariants, each with the tests that cover it. The most important:

- **Value conservation:** the campaign always holds exactly `reserve + pool`, and every transition fixes the next value exactly (`batch_fails_when_campaign_is_underfunded`, `approve_fails_releasing_too_much`, `refund_fails_paying_more_than_share`).
- **Every release is authorized and bounded** (`approve_fails_without_reviewer`, `approve_fails_after_milestone_deadline`, `committee_approve_fails_via_deposit_path`, `approve_fails_skipping_a_milestone`).
- **Releases go only to the creator, through library vesting** (`approve_fails_with_wrong_beneficiary`, `approve_fails_paying_tranche_to_someone_else`, `approve_fails_without_fee`).
- **No double satisfaction:** one campaign input per transaction, distinct outputs (`two_campaigns_in_one_tx_fail`, `batch_fails_when_two_orders_share_an_output`, `approve_fails_when_fee_output_is_the_vesting_output`).
- **The fee is capped at 5%** even if Settings is misconfigured (`launch_fails_when_settings_fee_exceeds_cap`).

## The web app

- **The provider key stays on the server.** The browser reaches the chain only through `/api/chain`, which:
  - accepts a fixed list of calls and refuses anything else;
  - caps the request body at 256 KB.

  The key is never in the page bundle.
- **Text from the chain is treated as untrusted.** Campaign metadata and reviewer notes are cut to length and stripped of control and bidirectional characters. They are rendered as text only, never as HTML or links, including the "link" field.
- **The wallet signs; the app never holds a user's key.** The app builds an unsigned transaction and the CIP-30 wallet shows it to the person before signing.
- **The keeper's key is a fee wallet.** When the keeper is on, the server holds one mnemonic (`KEEPER_MNEMONIC`) for a wallet that only pays network fees. It sends only Batch, Finalize and an overdue Reject, which anyone may send and whose amounts the validator pins, so a stolen keeper key loses the fee money and nothing else. `/api/keeper` refuses any caller without the cron secret (compared in constant time), and each call sends at most one transaction, only when one is due, so it cannot be used to drain the fee wallet.
- **No trackers, no cookies.** The only browser storage is the name of the last wallet used.

## Limits that remain

These are part of the design and stated in the spec:

- **The reviewer is trusted to judge honestly.** A reviewer can approve bad work. Backers choose a campaign partly by its reviewer, and a committee (M-of-N smart wallet) lowers the risk of a single bad key. Committees set up by Tranche are frozen: nobody can change their members. The key that set one up can close it, which only stops its decisions; the campaign then fails at its next review date and refunds.
- **A creator can name themselves reviewer.** That campaign only protects against a missed goal. The CLI warns, and the app says so on the project page.
- **Released money is the creator's.** There is no claw-back of a tranche once approved.
- **Refunds are serialized,** one per block per campaign.
- **A stranded reserve.** If a share holder never refunds, a failed campaign cannot be closed, and its 5 ADA reserve stays.
- **The protocol admin** can pause new launches and batches, and set the fee for new campaigns, up to 5%, after a 1-hour delay. The admin cannot touch money already in a campaign.

## Before mainnet

1. An external audit of the validator and of its use of contracts-library.
2. Wait for an audited contracts-library release and re-pin both the Aiken and npm packages to it.
3. Put the protocol admin key behind a multisig (the library smart wallet can hold the Settings authorization).
4. Run a public bug bounty on preprod with real reviewers.
