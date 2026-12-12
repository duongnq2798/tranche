# Design

Tranche is milestone escrow for crowdfunding. A creator raises ADA for a project. Backers' money stays in a Cardano script and reaches the creator one part ("tranche") at a time, each part only after a reviewer named at launch approves the matching milestone. If the goal is missed, a milestone is rejected, or a review runs late, every backer takes back their share of what has not been paid.

The exact rules are in [spec/tranche.md](../spec/tranche.md). This document explains the shape of the system and why it is built this way.

## The problem

Crowdfunding asks backers to pay everything up front and hope. When a project stalls after the first month, the money is already gone. On Cardano, grants and community raises have the same shape: one transfer, then trust.

The fix most people reach for is a multisig or a manual escrow agent. Both hold the whole sum, both depend on people acting on time, and neither gives backers an automatic way out. Tranche replaces that with rules the ledger enforces:

- money moves only by milestone, and only the share each milestone was given at launch;
- a reviewer who disappears can only end the campaign, never trap the funds;
- refunds are pro rata and need nobody's permission.

## Components

```
tranche/
├── on-chain/     Aiken validator: one multivalidator (spend + mint)
├── off-chain/    TypeScript library + CLI (MeshJS): every transaction builder
├── frontend/     Next.js web app; imports off-chain as a library
├── devnet/       Yaci DevKit: throwaway chain for the e2e test
└── spec/         The protocol specification
```

```
            ┌──────────────────────── browser ───────────────────────┐
            │  Next.js pages (server-rendered from chain data)        │
            │  CIP-30 wallet ── tranche-off-chain builders (lazy)     │
            └──────────────┬──────────────────────────────────────────┘
                           │ POST /api/chain (allowlisted calls only)
            ┌──────────────▼──────────────┐
            │ Next.js server (Vercel)     │  provider key lives here only
            └──────────────┬──────────────┘
                           │ Blockfrost / Demeter / Koios
            ┌──────────────▼──────────────────────────────────────────┐
            │ Cardano preprod                                         │
            │  Tranche script ── reads ──▶ Settings (contracts-library)│
            │        │ approve                                        │
            │        └──────────▶ Linear vesting (contracts-library)  │
            │  Reviewer: a key, a script, or a smart wallet (M-of-N)  │
            └─────────────────────────────────────────────────────────┘
```

### On-chain

One Aiken multivalidator (`on-chain/validators/campaign.ak`, logic in `on-chain/lib/tranche/logic.ak`) does everything:

- it holds every campaign and every pledge order (spend);
- it mints the campaign NFT and the share tokens (mint), so the policy id is the script hash.

It is parameterised by the Settings NFT and by the linear vesting script hash. That binds every deployment to exactly one Settings instance and one vesting contract: a campaign cannot be pointed at a fake fee setting or a fake stream.

A campaign is one UTxO carrying its NFT and a datum. The datum has the **terms**, which never change after launch, and the **state**, which each transition updates (`raised`, `released`, `pool`, `shares`, `status`). Every transition spends exactly one campaign UTxO and recreates it with an exact value and an exact datum, so the validator never has to trust what a transaction builder claims.

### Off-chain

`off-chain/src/tranche.ts` builds every transaction: launch, pledge, cancel pledge, batch, finalize, approve, reject, refund, claim, close. `off-chain/src/settings.ts` drives the Settings instance (launch, propose a change, apply it after the delay).

The same library runs in three places, so there is one source of truth for transaction building:

- the CLI (`npx tsx src/cli.ts …`, or the `just` recipes);
- the devnet end-to-end test;
- the browser, where the web app imports it lazily when a wallet acts.

Campaign text (title, summary, milestone names, reviewer name) is written to the launch transaction's metadata under label 8754. Reviewer notes go in the approve and reject transactions. The chain keeps only money terms in the datum, and the text costs no server and no database. Text is split into 64-byte pieces (a ledger rule), and the reader strips control and bidirectional characters, because anyone can write metadata. A project's cover picture is named, not linked: metadata carries a short name such as `solar`, and the app draws its own covers, so a project page never loads an image from an address someone else chose.

### Web app

Next.js 16 (App Router, webpack build), deployed on Vercel at https://tranche-bay.vercel.app.

- **Reads on the server.** Pages are rendered on the server from chain data: `/explore` every 20 s, a project page every 15 s. A visitor without a wallet sees real numbers on first paint.
- **The provider key never reaches the browser.** The browser talks to the chain only through `POST /api/chain`, which allows a fixed list of calls (UTxO lookups, protocol parameters, evaluate, submit and a few more) and caps the body at 256 KB. The key can be a Blockfrost project id, a Demeter key or a Koios token (`frontend/.env.example`).
- **Wallets connect over CIP-30** (Lace, Eternl, …). The app checks the wallet's network, then loads Mesh and the Tranche builders only at that point, so the first page stays light.
- **A transaction is shown as done only when the chain has it.** The status goes build → sign in your wallet → sent → confirmed, and "confirmed" waits until the provider returns the transaction's outputs.
- **The launch form checks the validator's rules before signing** (`frontend/src/lib/terms.ts` mirrors them: at least 10 ADA per part, shares summing to 100%, dates in order). A person sees a plain sentence instead of a script failure.

## Why batching

On Cardano, a campaign is one UTxO, and one UTxO can be spent once per block. If every backer spent the campaign UTxO directly, two backers in the same block would collide and one would fail.

So a backer never touches the campaign. A pledge is its own UTxO (an "order") at the script, which any number of backers can create in the same block. Anyone can then run **Batch**, which folds many orders into the campaign in one transaction and mints each backer's share tokens straight to their address. The validator pins every amount and every output, so the batcher cannot take or redirect anything. A backer can cancel an order until it is batched.

Refunds still go through the campaign UTxO, one per block. That is acceptable because refunds happen once, at the end, and nobody races for them.

## How contracts-library is used

Tranche uses three contracts from IOG's [contracts-library](https://github.com/input-output-hk/contracts-library) v0.2.0, each for the job it was made for.

| Piece | Role in Tranche |
|---|---|
| **Settings** (`settings_typed`) | Holds the protocol parameters: pause flag, fee and fee address, minimum pledge, maximum milestones. Changes go through propose → wait `apply_delay` → apply (1 hour on preprod), so nobody can change a parameter between a user reading it and signing. Only Launch and Batch read it; see "Settings can never lock funds" below. |
| **Linear vesting** | Every approved tranche is paid into a vesting stream to the creator rather than straight to their wallet. The validator checks the vesting output exactly: script hash, beneficiary, amount, start time within the approval window, and length. The creator claims it as it vests. |
| **Smart wallet** | A campaign's reviewer can be an M-of-N committee. The validator accepts the committee only when the wallet UTxO is spent with its `Spend` redeemer, the path on which the library checks the M-of-N signatures. The `Deposit` path does not count (test `committee_approve_fails_via_deposit_path`). |

`authorization.is_authorized` from the library checks the creator and a single-key or script reviewer.

## Key decisions and trade-offs

- **Fee terms are copied into each campaign at launch.** Approve never reads Settings. A later change to Settings (a higher fee, a pause, even a broken Settings UTxO) cannot reprice or block a live campaign. The cost is that a fee change only affects new campaigns.
- **The fee is capped at 5% in the validator itself,** whatever Settings says. A misconfigured or compromised Settings cannot take more.
- **Pause blocks only Launch and Batch.** It stops new money from coming in. It never stops an approval, a rejection, a refund or a close, so funds already in a campaign can always leave by the rules.
- **A late review fails the campaign.** After a milestone's deadline, anyone can reject it. A reviewer who vanishes leads to refunds, not to locked funds.
- **Shares are tokens.** One share per pledged lovelace, minted to the backer. Refunds are pro rata to shares, and the last holder takes the remainder, so rounding never strands a lovelace. Shares are transferable, which keeps the escrow simple but means whoever holds them can refund.
- **Released money cannot be clawed back.** A tranche belongs to the creator once approved. Streaming smooths the payout; it does not reverse it. Backers are protected on what has not been released, which the app says in plain words.
- **The script is read, not carried.** It is published once as a reference script, in an output at an address no transaction can spend from (a native script valid only before slot 0), so nobody, the deployer included, can remove it. Transactions shrink from about 10 KB to 0.5–2.6 KB, fees fall by 29–45%, and a batch fits about 50 pledges instead of 30. The library still accepts no reference and attaches the script, so a fresh deployment works before its script is published.
- **Committees are frozen at birth.** A committee is two contracts-library pieces: a Settings instance holding its members and threshold, and a smart wallet that checks them. Tranche launches both in one transaction and gives the Settings a propose credential nobody can satisfy (a native script valid only before slot 0), so the members can never be swapped after backers have read them. A committee's decision spends its wallet and recreates it unchanged, so voting costs the committee nothing but the fee. The cost of freezing: a member who loses a key cannot be replaced, so creators should pick a threshold that tolerates one lost key (2 of 3, 3 of 5).
- **A reviewer's record is read, not kept.** Every campaign NFT ever minted under the Tranche policy has its history on chain. The project page walks each one's states and counts, for the same reviewer, the milestones approved, rejected before their date, and left to pass their date. No database, and closed campaigns still count.
- **A keeper, not an operator.** Batch, Finalize and an overdue Reject need no particular signer, so left alone they keep people waiting: pledges outside the pot, a closed collection still shown as collecting, a late review blocking refunds. The keeper (`off-chain/src/keeper.ts`) plans what is due from chain state alone and sends one transaction a round, most urgent first: batches by nearest deadline, then finalizations, then overdue reviews. It runs as a Vercel Cron job every two minutes or as `just keeper` anywhere. It holds no power beyond a visitor's, and if it stops, every button it presses is still on the project page.
- **No backend.** Campaign data is the chain; campaign text is transaction metadata. The hosted app is a convenience: anyone can run it with their own provider key (`just frontend`), or use the CLI.

## What is not built yet

- Committee signing in the browser. A committee decides with the CLI (`committee.voteParts` collects the members' signatures); the website shows committees and their decisions but does not yet pass a half-signed transaction between members.
- An external audit. See [SECURITY_REVIEW.md](SECURITY_REVIEW.md).
