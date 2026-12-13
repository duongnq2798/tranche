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
| Transaction builders | `off-chain/src/tranche.ts`, `off-chain/src/settings.ts`, `off-chain/src/metadata.ts`, `off-chain/src/committee.ts`, `off-chain/src/keeper.ts`, `off-chain/src/cli.ts` |
| Web app server | `frontend/src/app/api/chain/route.ts` (chain proxy), `frontend/src/app/api/keeper/route.ts`, `frontend/src/server/*` |

Out of scope: the contracts-library validators themselves (Settings, linear vesting, smart wallet), which Tranche uses as published.

## Method

1. **Specification first.** `spec/tranche.md` states every transition, who may run it, its time bounds and its exact outputs, plus ten invariants. The validator was reviewed line by line against it.
2. **Attacker per role.** For each actor (creator, backer, reviewer, batcher, protocol admin, a stranger), we asked what they could steal, lock, misroute or reprice, alone or with one other actor.
3. **A failing test for every rule.** Each rule in the spec has a test that builds a transaction breaking only that rule and expects the validator to fail. There are 92 such Aiken tests; most are of this kind. Five more are property tests that run the validator on random transactions, for 97 in all.
4. **Random transactions.** Five property tests (with `aiken-lang/fuzz`) build transactions from random amounts and run the real validator on them: refunds pay exactly the pro-rata share and never 1 lovelace more; any number of refunds empties the pool exactly; approving every milestone pays out exactly what was raised, with the fee at most 5%; a batch mints one share per pledged lovelace; a launch passes only if the fee is at most 5%. To check the tests can fail, we broke the expected refund by 1 lovelace and both refund properties caught it.
5. **End to end on a real ledger.** The devnet test runs two full campaigns (one completes, one fails and refunds) through the real ledger and the real library contracts, including refused actions (a creator approving their own milestone, a stranger cancelling someone's pledge, a stranger rejecting before the deadline).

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

## Second review (11 December 2026)

After committees and the keeper were added, the code was reviewed again by two reviewers who had not written it: one read the validator and the contracts-library code it calls, the other the library, CLI and web app. Each finding below was checked against the code before it was fixed.

**The validator.** No critical, high or medium problem was found. The review traced mint authority, value conservation, double satisfaction, batch routing, the committee check, time bounds and refund rounding, each to the line that enforces it. It raised two low items:
- **No upper bound on review dates.** The contract accepts a first review date years away. With a reviewer who never acts, backers' money would wait until that date. The validator is unchanged (its address is deployed); the library and the launch form now refuse a review date more than a year after the one before it, and the form keeps collection to at most 180 days. A campaign built by other tools could still set far-off dates, and its page shows the dates.
- **The fee output's datum is not checked.** This can only affect the protocol's own fee address, never backers or creators. Tranche's fee address is a key address, where a datum does nothing.

**The library, CLI and web app.**

| # | Severity | Problem | Fix (commits `dc5664f`, `9744747`) | Guarded by |
|---|---|---|---|---|
| 1 | High | **A committee member signed a vote without seeing it.** `committee-sign` showed the decision written in the vote file and signed the transaction inside it. Whoever wrote the file could have put a different transaction there, for example one spending the member's own coins. | `reviewVoteTx` reads the transaction itself. It refuses unless the transaction only spends one Tranche campaign and this committee's wallet, returns the wallet unchanged, moves the campaign by one approval or rejection, and costs the signer no more than the fee (plus a minimum-ADA top-up for the member who pays). It refuses certificates, withdrawals, governance actions and foreign mints. It prints the decision it found, not the one the file claims. | `committee.test.ts`, on real preprod transactions: the 2-of-3 approval, a keeper batch, a plain payment |
| 2 | High | **A page could show a fake committee.** The members and threshold were read from any committee-shaped datum in the wallet's mint transaction. | The page rebuilds the frozen Settings and wallet scripts from that transaction's own inputs and shows the members only if the result is exactly the reviewer's wallet. Otherwise it says the members could not be confirmed. It warns when the creator sits on the committee. | Checked on the preprod committee project |
| 3 | Medium | **One order could block every batch of a campaign.** An order carrying no more ADA than its pledge makes its backer output fall below the ledger minimum, so the batch cannot be built. | `isBatchable` leaves such orders out, in the batch builder and in the keeper's plan; `pledge` refuses a deposit under 1.5 ADA. | `keeper.test.ts` |
| 4 | Medium | **Anyone could write "the reviewer's last note".** It was read from whatever transaction last moved the campaign, and anyone can finalize, end a late review or refund. | A note is shown only when the last move was the reviewer's own approval or early rejection. | `decision.test.ts` |
| 5 | Medium | **A reviewer's record could be made expensive to read.** Every campaign history was read at once, caches had no bound, and Blockfrost was read only to its first page. | At most eight histories at a time, bounded caches, every page read. | Code review |
| 6 | Low | **The pending total could be inflated** by orders whose datum claims more than they hold. | Only orders a batch can take are counted. | `isBatchable` tests |
| 7 | Low | **Junk campaigns could spend the keeper's fees.** | The keeper stops below a 10 ADA balance. | Code review |
| 8 | Low | **Proxy hygiene.** The body was read before its size was checked, and provider errors were returned as they came. | A declared oversized body is refused before reading; every provider secret is removed from errors the proxy or keeper returns. | Code review |

The same review confirmed no provider key or mnemonic reaches the browser, no HTML or link injection from chain text, and that an honest committee vote cannot move the committee's funds.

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
- **The chain proxy has no rate limit.** Anyone can use `/api/chain` within its list of allowed calls, which spends the site's provider quota. A per-visitor limit needs a shared store; it is not in place on preprod or mainnet yet, and the provider's own limits apply meanwhile.
- **A stranded reserve.** If a share holder never refunds, a failed campaign cannot be closed, and its 5 ADA reserve stays.
- **The protocol admin** can pause new launches and batches, and set the fee for new campaigns, up to 5%, after a 1-hour delay. The admin cannot touch money already in a campaign.

## Before mainnet is opened up

The contract was deployed on mainnet on 13 December 2026, before these steps. The mainnet app says at the pledge and launch steps that the money is real and the contracts are not audited. These steps come before Tranche is offered to outside creators or larger amounts:

1. An external audit of the validator and of its use of contracts-library.
2. Wait for an audited contracts-library release and re-pin both the Aiken and npm packages to it.
3. Put the protocol admin key behind a multisig (the library smart wallet can hold the Settings authorization). On preprod and on mainnet it is a single key today.
4. Add a per-visitor rate limit to `/api/chain`, and a per-campaign cap on how much a project can raise.
5. Run a public bug bounty on preprod with real reviewers.
