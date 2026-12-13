# Self-assessment

How the project stands against the five published criteria, with the gaps we know about. Each claim points to where it can be checked.

## 1. Technical execution

**Done**
- One Aiken multivalidator for every campaign and pledge (`on-chain/validators/campaign.ak`, logic in `on-chain/lib/tranche/logic.ak`). It is parameterised by its Settings instance and the vesting hash, so a deployment cannot be pointed at fake ones.
- Each transition rebuilds the next datum and value exactly, rather than checking a few fields ([spec/tranche.md](../spec/tranche.md), "State machine").
- Pledges are separate orders folded in by a permissionless batch, so backers in the same block never collide ([DESIGN.md](DESIGN.md), "Why batching").
- The script is published once as a reference script that nobody can spend, so a cancel is 469 bytes instead of 9,358, and a batch of 8 pledges is 2.6 KB instead of 11.5 KB ([TESTING_REPORT.md](TESTING_REPORT.md), "With the reference script").
- A reviewer can be a 2-of-3 (or any M-of-N) committee, set up from the launch form or the CLI with its members frozen. It ran on the devnet test and on preprod ([TESTING_REPORT.md](TESTING_REPORT.md), "On preprod: a committee reviews").
- A keeper adds waiting pledges, finalizes closed collections and ends overdue reviews on a schedule (Vercel Cron every two minutes, or `just keeper`). It ran on the devnet test and on preprod.
- One TypeScript library builds every transaction. The CLI, the devnet test and the web app all use it (`off-chain/src/tranche.ts`).
- The web app keeps the provider key on the server and gives the browser an allowlisted chain proxy (`frontend/src/app/api/chain/route.ts`).

**Gaps**
- The keeper's wallet pays every batch, finalization and overdue rejection. On mainnet that is an operating cost (about 0.35–0.45 ADA per transaction) with no on-chain tip to cover it yet.

## 2. Innovation

**Done**
- Milestone escrow where the rules, not a person, hold the money. Backers' refunds are pro rata and need nobody's permission.
- A missing reviewer cannot trap funds: after a milestone's deadline anyone can fail it, and refunds open.
- Released money streams through library vesting, so a payout is visible as it happens rather than as one transfer.
- Campaign text and reviewer notes live in transaction metadata, so the app needs no server or database. Every project page shows its reviewer's record, read from the chain: projects taken on, parts approved and rejected, reviews missed, closed projects included.

**Gaps**
- The reviewer is trusted to judge honestly. Committees and a public record reduce the risk; they do not remove it.

## 3. Completion

**Done**
- Validators are deployed on preprod. The README lists the script hashes, policy ids and addresses.
- The same contract was deployed on mainnet on 13 December 2026, with ADA and USDM, and the web app has a mainnet copy at https://tranche-mainnet.vercel.app. Its hashes and addresses are in the README and in `off-chain/deployments/mainnet.json`.
- A full lifecycle ran on preprod with four separate wallets: launch, pledge, cancel, batch, finalize, approve, claim, reject and refund. Every transaction hash is listed in [TESTING_REPORT.md](TESTING_REPORT.md).
- The web app is live at https://tranche-bay.vercel.app. It covers explore, project page, pledge, cancel, batch, review (approve or reject with a note), refund, claim, close and a launch wizard. It runs locally with `just frontend`, using a key from `frontend/.env.example`.
- The web app's wallet path ran on preprod twice. First through its own chain proxy with a mnemonic wallet (pledge, cancel, one batch of 8 orders), which found a proxy bug that would have stopped every browser transaction; it is fixed and has a test. Then by a person with Lace in Chrome: pledges, the keeper adding them to the project, and a project launch ([TESTING_REPORT.md](TESTING_REPORT.md#on-preprod-from-a-browser-wallet), and the [walkthrough video](https://tranche-bay.vercel.app/media/tranche-walkthrough.mp4)). That run found a balance bug (25 ADA shown instead of 15); it is fixed and has a test.

**Gaps**
- Lace was driven by hand, not by a test, and Eternl was not tried. Wallets handle collateral differently.
- No Playwright test drives the web app with a mock wallet.

## 4. Security

**Done**
- The first internal review found seven problems in the validator; all were fixed before preprod, each with a guarding test. A second review, after committees and the keeper, found no serious problem in the validator and eight in the library, CLI and web app (two high: blind committee signing and an unverified committee display); all eight were fixed ([SECURITY_REVIEW.md](SECURITY_REVIEW.md)).
- 109 Aiken tests. 104 break exactly one rule and expect the validator to fail; 5 are property tests that run the validator on random transactions.
- Settings can never lock or reprice money already raised: fee terms are copied at launch, and only Launch and Batch read Settings.
- The fee is capped at 5% by the validator itself.

**Gaps**
- No external audit, and contracts-library v0.2.0 is itself pre-release and unaudited. The mainnet app says so at the pledge and launch steps; an audit comes before Tranche is offered to outside creators.
- The protocol admin key is a single key on preprod and on mainnet; it should move to a multisig before mainnet is opened up.

## 5. Use of cardano-init and contracts-library

**Done**
- The repository's first commit is the `cardano-init` scaffold, with `--contracts-library` and the Yaci devnet. Its component layout, Justfiles, `.env` seam and blueprint contract are kept.
- `just build` and `just test` build and test every component in order, including the frontend. With `CARDANO_INIT_REQUIRE_DEVNET=1` they run the devnet end-to-end test, which fails instead of skipping when no devnet is available.
- Three contracts-library pieces, each for its intended purpose:
  - **Settings** for protocol parameters, with the propose, delay and apply flow;
  - **linear vesting** for every payout;
  - **smart wallet** as an M-of-N reviewer, accepted only on its signature-checking path.
- What got in the way while using these tools, and what we would suggest to their maintainers, is written down in [DEVX_NOTES.md](DEVX_NOTES.md).

**Gaps**
- Committee members sign with the CLI, passing a file; the web app does not yet pass a half-signed transaction between them.
