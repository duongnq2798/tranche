<p align="center">
  <img src="docs/media/card-home.png" alt="Tranche: back the work, not the promise" width="820">
</p>

<p align="center">
  <b>Crowdfunding that pays the creator one milestone at a time, on Cardano.</b><br>
  <a href="https://tranche-bay.vercel.app">Live app (preprod)</a> ·
  <a href="https://tranche-mainnet.vercel.app">Mainnet</a> ·
  <a href="#watch-the-two-minute-film">Film</a> ·
  <a href="#see-it-with-a-real-wallet">Wallet walkthrough</a> ·
  <a href="#try-it-in-five-minutes">Try it</a> ·
  <a href="#run-it-yourself">Run it yourself</a> ·
  <a href="#how-it-is-built">How it is built</a> ·
  <a href="spec/tranche.md">Specification</a>
</p>

# Tranche

**Back the work, not the promise.** Tranche is crowdfunding where the money is paid out one milestone at a time. Backers' money, in ADA or in a dollar stablecoin such as USDM, stays in a Cardano smart contract. The creator receives each part only after a reviewer, named before anyone pledges, approves that milestone. If the goal is missed, a milestone is rejected, or a review is late, every backer takes back their share of what was not paid.

**Try it:** https://tranche-bay.vercel.app (Cardano preprod, test ADA and tUSDM)

**Live on mainnet:** https://tranche-mainnet.vercel.app (real ADA and USDM; the contracts have no independent audit yet). The header switches between the two.

| | |
|---|---|
| **109** contract tests, 5 on random inputs | **62 / 62** off-chain tests in the devnet run, four full campaigns included, one in a test dollar |
| **6** real projects run on preprod, 2 of them in tUSDM | **Mainnet**: the same contract deployed, ADA or USDM |

## Watch the two-minute film

[![Watch the Tranche film (1 min 48 s)](docs/media/film-poster.png)](docs/media/tranche-film.mp4)

The problem, how Tranche works, and three things that really happened on preprod. Click the picture to play it (MP4, 1 min 48 s, voice and captions).

## See it with a real wallet

**[Watch the walkthrough](https://tranche-bay.vercel.app/media/tranche-walkthrough.mp4)** (2 min 30 s, voice and captions). A Lace wallet on preprod backs a project with 10 test ADA, the keeper adds the pledge to the project two minutes later, and the same wallet then launches a project of its own. The last part shows a project raised in tUSDM and paid out in dollars, and the switch to the mainnet copy, where the page says before you sign that the money is real. The **Watch demo** button on both sites plays the same video; the file is `frontend/public/media/tranche-walkthrough.mp4`.

Recording it turned up one bug the scripted tests had missed: My pledges counted 25 ADA instead of 15 while the wallet still listed a coin the chain had already spent. It was fixed in [`d4efdb7`](https://github.com/duongnq2798/tranche/commit/d4efdb7) with a test, and the run is written up in [docs/TESTING_REPORT.md](docs/TESTING_REPORT.md#on-preprod-from-a-browser-wallet).

## Why

On most crowdfunding platforms the creator receives everything when the campaign ends. If the work stalls a month later, backers have no way back. The usual fix is an escrow agent or a multisig, which still means someone holds all the money and has to act on time.

Tranche puts the rules in the contract instead:

- money leaves only by milestone, and only the share each milestone was given at launch;
- a reviewer who disappears can only end a project, never trap the money;
- refunds need nobody's permission;
- the fee (1% of each approved payout) is fixed per project and capped at 5% by the contract. A project that fails pays nothing.

### Raise in dollars, release by milestone

A creator picks the project's currency at launch: ADA, or a native token such as a dollar stablecoin. Pledges, payouts, the fee and refunds all move in that currency, so a goal of 2,000 dollars is still 2,000 dollars when ADA's price moves, and a backer who takes money back gets dollars back. On preprod the app offers tUSDM, Moneta's test USDM. The contract does not name any token: it holds whichever one the campaign chose, and every check counts that token and never confuses it with the ADA that outputs need in order to exist ([the rules](spec/tranche.md#invariants), 12 contract tests, a devnet campaign run end to end in a test dollar, and [two projects on preprod in tUSDM](docs/TESTING_REPORT.md#on-preprod-raised-in-a-stablecoin), one paid out and one refunded).

### Why now

Cardano already spends its own treasury this way. Since 2025 Intersect has paid treasury-funded vendors through smart contracts built by Sundae Labs: funds are released milestone by milestone, an oversight committee can stop a milestone when a vendor does not deliver, and money left unused goes back when the contract expires ([Intersect](https://docs.intersectmbo.org/cardano-facilitation-services/cardano-budget/intersect-administration-services/2025-treasury-withdrawal-smart-contracts), [the first vendor contract](https://intersectmbo.org/news/smart-contracts-in-action-the-first-vendor-contract-goes-on-chain)). Tranche gives anyone raising from the public the same discipline, with a reviewer they name themselves and refunds that need nobody's permission.

## How it works

```
 Backers ──pledge──▶  Cardano contract  ──part 1──▶  Creator
                     (holds every pledge)  part 2 ...
                            ▲
                 reviewer approves each part
        rejected, or not reviewed by its date ──▶ unpaid share goes back
```

1. **Launch.** The creator sets a goal, a deadline, the milestones with their share of the money, and the reviewer: one person or an M-of-N committee. None of this can change later.
2. **Pledge.** Backers pledge from 5 ADA. If the goal is missed, everyone takes their pledge back.
3. **Review.** For each milestone, the reviewer approves or rejects. Approved money streams to the creator over a set time.
4. **Refund.** If a milestone is rejected, or the reviewer misses its date, each backer can take back their share of everything not yet paid. Nobody has to agree first.

<p align="center">
  <img src="docs/media/shot-home.png" alt="The Tranche home page" width="820">
</p>

## Try it in five minutes

You need a Cardano wallet in your browser and some free test ADA. Nothing here has real value.

1. **Install a wallet** such as [Lace](https://www.lace.io) or [Eternl](https://eternl.io), and create a new wallet.
2. **Switch it to preprod**, the Cardano test network (in Lace: Settings → Network → Preprod).
3. **Get test ADA** from the [Cardano faucet](https://docs.cardano.org/cardano-testnets/tools/faucet). Choose *Preprod*, paste your wallet address, and wait a minute.
4. **Open https://tranche-bay.vercel.app**, press *Connect wallet*, and open a project on the explore page.
5. **Back it with 5 ADA**, or with tUSDM from [Moneta's faucet](https://tusdm.moneta.global) on a project that raises in tUSDM. Your wallet shows the transaction before you sign it. The pledge joins the project's pot when the next round of pledges is added; until then you can cancel it.

The site's [Help page](https://tranche-bay.vercel.app/help) answers the common questions: fees, refunds, reviewers, and what happens if something goes wrong. To see how your money is protected and where that protection stops, read [How your money is protected](https://tranche-bay.vercel.app/protection). To see what every reviewer has approved, rejected or let run late, read from the chain, open [Reviewers](https://tranche-bay.vercel.app/reviewers).

## What is live on preprod

<table>
  <tr>
    <td width="50%"><img src="docs/media/shot-project-committee.png" alt="A project reviewed by a 2-of-3 committee"><br><sub>A committee project: part 1 approved by two of three reviewers, 27.5 ADA released.</sub></td>
    <td width="50%"><img src="docs/media/shot-project-4.png" alt="A project that stopped halfway"><br><sub>A project that stopped halfway: the backers took back 18 and 42 ADA, 30 : 70 like their pledges.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/media/shot-start.png" alt="Starting a project"><br><sub>Start a project: goal, milestones, reviewer.</sub></td>
    <td><img src="docs/media/shot-protection.png" alt="How your money is protected"><br><sub>How your money is protected, and where that protection stops.</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/media/shot-m-home.png" alt="Home on a phone" width="240">
  &nbsp;&nbsp;
  <img src="docs/media/shot-m-project.png" alt="A project on a phone" width="240">
</p>

Every value can be checked on [preprod Cardanoscan](https://preprod.cardanoscan.io). The Tranche script is bound to its Settings instance, so these hashes belong to this deployment (`off-chain/deployments/preprod.json`, built from `blueprint/plutus.json` with contracts-library 0.2.0).

| What | Value |
|---|---|
| Tranche validator (spend + mint), script hash and token policy id | `99f6e90d7f86c3cc05a7c1ef87a9dba9715534388164e010cc63efac` |
| Tranche script address (campaigns and pledge orders) | [`addr_test1wzvld6gd07rv8nq95lq7lpafmw5hz4f58zqkfcqse337ltqgk2grr`](https://preprod.cardanoscan.io/address/addr_test1wzvld6gd07rv8nq95lq7lpafmw5hz4f58zqkfcqse337ltqgk2grr) |
| Settings (contracts-library), NFT policy id | `280ffd428e39461a7754b7ccb7a11c4e59a2b6e3b07615566aa5734a` |
| Settings NFT token name | `73657474696e6773` ("settings") |
| Settings script address | [`addr_test1wq5qll2z3cu5vxnh2jmuedapr389ng4kuwc8v92kd2jhxjshqscv6`](https://preprod.cardanoscan.io/address/addr_test1wq5qll2z3cu5vxnh2jmuedapr389ng4kuwc8v92kd2jhxjshqscv6) |
| Settings launch transaction | [`7375843109951fe0c1c6d69dec8ae1174c0e55a600fd88516b15f0e293e13270`](https://preprod.cardanoscan.io/transaction/7375843109951fe0c1c6d69dec8ae1174c0e55a600fd88516b15f0e293e13270) |
| Settings admin key hash (proposes and applies changes, 1 h delay) | `4a7cf8a8d18c2a27e226640421c7e39de375dd027d1031ad77746414` |
| Tranche reference script (read by every transaction; the address can never be spent from) | [`ff035660…#0`](https://preprod.cardanoscan.io/transaction/ff0356605dc0b3ef07b659e182ad29c7dcc7a732a8a5e0785dcc4f1c573fb6be) at `addr_test1wp8v2rexyjaxyppmaezyfz7fkwy059ewpde7l9xr4vhcp9qvrkvl0` |
| Linear vesting (contracts-library), script hash | `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1` |
| Linear vesting script address (released tranches stream from here) | [`addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq`](https://preprod.cardanoscan.io/address/addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq) |

Protocol parameters: not paused, 1% fee on each approved payout, minimum pledge 5 ADA, at most 10 milestones per project.

Projects on this version, raised in tUSDM (Moneta's test USDM):

| Project | What happened |
|---|---|
| [Raised in dollars, delivered](https://tranche-bay.vercel.app/p/7796fa5f588d7889c5e9a7f1cabdd436d68946b374c2bded86650003) | Two backers, 110 tUSDM. Both milestones approved; the creator was paid in tUSDM, less the 1% fee, also in tUSDM. |
| [Raised in dollars, stopped halfway](https://tranche-bay.vercel.app/p/97ee1a493b116923746120b2ef73221ac51c932d2894eb7400d60001) | First milestone paid, second rejected. The backers took back the other 60 tUSDM, 18 and 42, in proportion to their pledges. |

The [explore page](https://tranche-bay.vercel.app/explore) also lists nine example projects launched by the team, two of them raising in tUSDM.

The first version of the contract (policy `b14f8cea422e244d0ca58e0c9465993047bfc3fcda055d908b918d72`, before projects could choose their currency) ran four projects under the same Settings instance. Their transactions stay on chain, and their reviewers' records still count on the site:

| Project | What happened |
|---|---|
| A public test project | Open for pledges, so anyone could try the flow. Its reviewer was the creator's own wallet. |
| A project that delivers | Two backers, 110 ADA. Both milestones approved; the creator was paid in two streams. |
| A project that stops halfway | First milestone paid, second rejected. The backers took back the other 60 ADA, 18 and 42 ADA, in proportion to their pledges. |
| A project a committee reviews | Any 2 of 3 reviewers must sign. Milestone 1 was approved by two of them; milestone 2 is open for review until 23 December 2026. |

Every transaction of those runs is listed in the [testing report](docs/TESTING_REPORT.md).

## Live on mainnet

The same contract runs on Cardano mainnet, deployed on 13 December 2026 by `off-chain/scripts/mainnet-deploy.ts` from a wallet used only for deploying. It cost 46.95 ADA: 5 ADA held by the Settings instance, 41.06 ADA locked with the reference script, and 0.89 ADA in fees. The web app at [tranche-mainnet.vercel.app](https://tranche-mainnet.vercel.app) offers ADA and USDM, Moneta's dollar stablecoin, and says at the pledge and launch steps that the money is real and the contracts are not audited yet.

| What | Value |
|---|---|
| Tranche validator, script hash and token policy id | `180c6cba382f78325f27ba2afd9988489fc3dd3ccb4ed0607c8fe742` |
| Tranche script address | [`addr1wyvqcm968qhhsvjly7az4lve3pyfls7a8n95a5rq0j87wssssd76j`](https://cardanoscan.io/address/addr1wyvqcm968qhhsvjly7az4lve3pyfls7a8n95a5rq0j87wssssd76j) |
| Settings launch transaction | [`b69e46f32edf…`](https://cardanoscan.io/transaction/b69e46f32edf1d04da4693537271a6a01d653a274dcb2ee9de34f3578d649ac9) |
| Settings admin key hash (1 h delay on any change) | `a526660c21dbffd88aacf58f1151a330b22f1d583df98ebae09d560c` |
| Tranche reference script | [`2068f71483d4…#0`](https://cardanoscan.io/transaction/2068f71483d4e662067e773c0b28f981e9698b685cdda3ba6e70da62a81057f7) |
| USDM (policy id + asset name) | `c48cbb3d5e57ed56e276bc45f99ab39abe94e6cd7ac39fb402da47ad` `0014df105553444d` |

Protocol parameters are the same as on preprod: 1% fee on each approved payout, minimum pledge 5 ADA, at most 10 milestones. The record is `off-chain/deployments/mainnet.json`.

## Share cards

Every page has its own preview card for X, Telegram and Discord, drawn by the app itself (`frontend/src/app/**/opengraph-image.tsx`). Project pages draw theirs from the chain, so the card shows the project's real progress.

<p align="center">
  <img src="docs/media/card-project.png" alt="Share card for a project page" width="400">
  <img src="docs/media/card-protection.png" alt="Share card for the protection page" width="400">
</p>

## Team

| Member | Role | GitHub |
|---|---|---|
| Nguyễn Quốc Dương | Everything: contract, transaction library, web app, deployment, docs | [@duongnq2798](https://github.com/duongnq2798) |

## Run it yourself

### What you need

- [just](https://just.systems) 1.37 or newer, Node.js 22 or newer, and [Aiken](https://aiken-lang.org) 1.1.24.
- For the end-to-end test only: [Yaci DevKit](https://devkit.yaci.xyz) (`npm install -g @bloxbean/yaci-devkit`). It runs on Linux and macOS; on Windows use WSL2.

### Build and test

```bash
git clone https://github.com/duongnq2798/tranche && cd tranche
just build    # contract first (it writes blueprint/plutus.json), then the library and the web app
just test     # contract tests, library tests, web app tests, then the end-to-end test on a local devnet
```

The end-to-end test starts a throwaway Yaci devnet, runs four whole projects through it (one delivers, one fails and refunds, one reviewed by a committee, one raised in a test dollar), and shuts it down. Without Yaci DevKit installed it is skipped; set `CARDANO_INIT_REQUIRE_DEVNET=1` to make a skip fail instead.

### The web app

```bash
cp frontend/.env.example frontend/.env.local   # then fill in ONE chain provider (see below)
just frontend                                  # http://localhost:3000
```

Any one of these works as the chain provider for preprod:

- a [Demeter](https://demeter.run) Blockfrost port key (`DEMETER_API_KEY`). The live site uses this;
- a [Koios](https://koios.rest) token (`KOIOS_TOKEN`). Or leave the token empty and set `KOIOS_URL=https://preprod.koios.rest/api/v1` to use Koios's free public tier, with no key at all;
- a [Blockfrost](https://blockfrost.io) project id (`BLOCKFROST_PROJECT_ID`). Blockfrost is closing: its preprod stops on 30 December 2026 and its mainnet on 31 January 2027, so prefer one of the two above.

The key stays on the server. The browser reaches the chain only through the app's `/api/chain` route, which accepts a short list of read, evaluate and submit calls.

Optionally, the app runs a **keeper**. Every two minutes Vercel Cron calls `/api/keeper`, which adds waiting pledges to their project's pot, records whether a closed collection met its goal, and ends reviews left past their date. These are actions anyone may take; the keeper only saves people the wait, and pays the network fees from its own wallet. Set `KEEPER_MNEMONIC` (a new wallet holding only fee money) and `CRON_SECRET` to turn it on. The same keeper runs from the command line: `just -f off-chain/Justfile keeper`.

### The command line

Everything the web app does can also be done from `off-chain/`, with a wallet mnemonic and a provider key in `off-chain/.env.local` (`MNEMONIC`, `DEMETER_API_KEY`):

```bash
just -f off-chain/Justfile dev                              # status: deployment, parameters, live projects
just -f off-chain/Justfile launch 100 60 4000,6000 30       # goal 100 ADA, 60 minutes to raise, 40% / 60%, a milestone every 30 minutes
just -f off-chain/Justfile pledge <project-id> 10           # pledge 10 ADA
just -f off-chain/Justfile campaign batch <project-id>      # add waiting pledges to the pot (anyone can)
just -f off-chain/Justfile campaign approve <project-id>    # as the reviewer
just -f off-chain/Justfile claim                            # as the creator: collect what has streamed
just -f off-chain/Justfile keeper                           # add waiting pledges, finalize, end late reviews, every minute
just -f off-chain/Justfile settings-init 3600000            # deploy your own Settings instance (1 hour change delay)
just -f off-chain/Justfile publish-script                   # then publish the Tranche script once as a reference script
```

A review committee signs one member at a time, passing a file that holds no secret:

```bash
cd off-chain
npx tsx src/cli.ts committee-init 2 <addr1>,<addr2>,<addr3>               # any 2 of 3; prints the committee id
npx tsx src/cli.ts launch 100 60 4000,6000 30 60 committee:<committee-id>   # a project the committee reviews
npx tsx src/cli.ts committee-vote approve <project-id> <committee-id> <addr1>,<addr2> "Checked the demo"
npx tsx src/cli.ts committee-sign vote-<…>.json                              # each listed member, in turn; the last one submits
```

## How it is built

### Architecture

```
 ┌──────────────────────────── browser ─────────────────────────────┐
 │  Next.js pages, rendered on the server from chain data           │
 │  CIP-30 wallet ──────────────── Tranche transaction builders     │
 └───────────────┬──────────────────────────────────────────────────┘
                 │ POST /api/chain: a fixed list of read, evaluate and submit calls
 ┌───────────────▼───────────────┐      ┌───────────────────────────┐
 │ Next.js server (Vercel)       │◀─────│ Vercel Cron, every 2 min: │
 │ the provider key lives here   │      │ /api/keeper (optional)    │
 └───────────────┬───────────────┘      └───────────────────────────┘
                 │ Demeter, Koios or Blockfrost
 ┌───────────────▼──────────────────────────────────────────────────┐
 │ Cardano (preprod, and mainnet)                                   │
 │  Tranche multivalidator ── reads ──▶ Settings (contracts-library)│
 │     │ approve: each payout goes to                               │
 │     └────────────▶ Linear vesting (contracts-library)            │
 │  Reviewer: one key, a script, or a smart wallet (M of N)         │
 └──────────────────────────────────────────────────────────────────┘
```

- **No backend and no database.** Money terms and state live in the campaign's datum. Text (title, summary, milestone names, reviewer notes) is transaction metadata under label 8754, split into 64-byte pieces and cleaned of control and bidirectional characters when read (`off-chain/src/metadata.ts`).
- **One transaction library everywhere.** `off-chain/src/tranche.ts` builds every transaction. The command line, the devnet test and the web app all call it, so there is one source of truth for what a transaction looks like.
- **The provider key never reaches the browser.** The browser sends chain calls to `/api/chain`, which allows a fixed list (`frontend/src/server/chain-allowlist.ts`) and caps the body at 256 KB.
- **A transaction is shown as done only when the chain has it.** The page goes from building, to signing in the wallet, to sent, and shows confirmed only once the provider returns the transaction's outputs.

### On chain: one validator, two tokens

One Aiken multivalidator (`on-chain/validators/campaign.ak`, logic in `on-chain/lib/tranche/logic.ak`) holds every campaign and every pledge order, and mints Tranche's tokens. Its policy id is therefore its script hash. It is parameterised by its Settings instance and by the vesting script hash, so a deployment cannot be pointed at a fake fee setting or a fake stream.

| Token | Name | Supply |
|---|---|---|
| Project NFT | `"c" ++ campaign_id` | One per project. Minted at launch, burned at close. |
| Share token | `"s" ++ campaign_id` | One per pledged unit of the project's currency (one per lovelace, or one per micro-dollar). Minted when pledges join the pot, burned by a refund. Transferable. |

`campaign_id` comes from a UTxO that launch spends, so it can never be reused. A project is one UTxO holding its NFT and a datum in two parts:

- **Terms**, fixed at launch and never changed: creator, reviewer, currency, goal, deadline, milestones (each a share of the goal and a review date), stream length, and the fee copied from Settings.
- **State**, rewritten by each step: `raised`, `released`, `pool`, `shares` and `status`.

Every step spends exactly one project UTxO and recreates it with an exact value and an exact datum, so the validator never trusts what a transaction builder claims.

### The steps

```
            Launch
              │
              ▼
        Fundraising ──Batch──▶ Fundraising
         │       │
 Finalize│       │ CreatorCancel, or Finalize with the goal missed
 goal met│       ▼
         │     Failed ──Refund──▶ Failed ──(no shares left)──▶ Close
         ▼       ▲
     Active{0} ──Approve──▶ Active{1} … ──Approve (last)──▶ Completed ──▶ Close
         │                     │
         └──────Reject─────────┴──▶ Failed
```

| Step | Who may send it | Main rule |
|---|---|---|
| Launch | the creator | Settings not paused; fee at most 5%; milestone shares sum to 100%, each at least 10 ADA (or 10 dollars); review dates after the deadline and in order. |
| Pledge order | any backer | A separate UTxO, so any number of backers can pledge in the same block. Runs no script; cancellable until it joins the pot. |
| Batch | anyone | Folds many orders into the pot before the deadline and mints each backer's shares to their own address. Every amount and output is pinned, so whoever sends it can take or redirect nothing. |
| Finalize | anyone, after the deadline | Active if the goal was met, otherwise Failed. |
| Approve | the reviewer, before the milestone's date | Releases exactly that milestone's share: the fee to the protocol, the rest into a linear vesting stream to the creator, starting within an hour of the approval. |
| Reject | the reviewer, or anyone once the date has passed | The project fails; nothing more is released. |
| Refund | any share holder | Burns shares for the same fraction of the pool. The last holder takes the remainder, so rounding never strands money. |
| Close | the creator | Only when the pool is empty; burns the NFT and returns the reserve locked at launch (at least 5 ADA). |

The full rules, with every field and validity range, are in [spec/tranche.md](spec/tranche.md).

### Rules the validator enforces

Each rule below names tests that break it on purpose and expect the validator to refuse ([spec/tranche.md](spec/tranche.md#invariants) lists them all).

1. **Value is conserved.** The pool always equals raised minus released minus refunded, and each step fixes the project's value exactly (`approve_fails_releasing_too_much`, `prop_milestones_release_exactly_what_was_raised`).
2. **Shares match the money.** One share per pledged unit, minted only by Batch and burned only by Refund (`batch_fails_when_extra_shares_are_minted`, `prop_batch_mints_one_share_per_pledged_lovelace`).
3. **Every payout is authorized and bounded:** the reviewer signs, before the milestone's date, and no more than that milestone's share leaves (`approve_fails_without_reviewer`, `approve_fails_after_milestone_deadline`).
4. **Payouts go to the creator through library vesting,** and a stream cannot be backdated (`approve_fails_with_wrong_beneficiary`, `approve_fails_with_backdated_stream`).
5. **Refunds are pro rata,** for any number of backers in any order (`prop_refunds_drain_the_pool_exactly_and_fairly`).
6. **Terms never change** after launch.
7. **Settings can never lock or reprice money already raised.** Only Launch and Batch read it (`approve_ignores_later_settings_changes`).
8. **No double satisfaction.** One project per transaction, and distinct outputs for each backer, stream, fee and project (`two_campaigns_in_one_tx_fail`).
9. **The fee is capped at 5%** by the validator, whatever Settings says (`prop_launch_respects_the_fee_cap`).
10. **Only the creator launches under their name** (`launch_fails_without_creator_signature`).
11. **A project's currency is never confused with ADA** (`usd_approve_fails_when_the_fee_is_paid_in_ada`, and seven more).

### Decisions and their trade-offs

- **Pledges are batched.** A project is one UTxO, which can be spent once per block. Backers never touch it: each pledge is its own UTxO, and anyone can fold many of them in at once. Refunds still go through the project, one per block, which is fine because they happen once, at the end.
- **A late review fails the project.** A reviewer who disappears can only end it, never trap the money.
- **The fee is copied into each project at launch.** A later change to Settings, a pause, or even a broken Settings UTxO cannot reprice or block a live project. A fee change only affects new projects.
- **Pause stops new money only.** It blocks Launch and Batch, never an approval, a rejection, a refund or a close.
- **Released money is the creator's.** There is no claw-back; backers are protected on what has not been released, and the app says so in plain words.
- **The script is read, not carried.** It is published once as a reference script at an address no transaction can spend from (a native script valid only before slot 0), so nobody, the deployer included, can remove it.
- **Committees are frozen at birth.** A committee is a contracts-library smart wallet plus a Settings instance holding its members and threshold. Tranche gives that Settings a propose credential nobody can satisfy, so the members backers read can never be swapped. The cost: a lost key cannot be replaced, so a threshold should tolerate one (2 of 3, 3 of 5).
- **A reviewer's record is read from the chain,** not kept anywhere: the site walks every project NFT ever minted and counts, per reviewer, the milestones approved, rejected and left past their date (`frontend/src/server/history.ts`).
- **A keeper, not an operator.** Batch, Finalize and an overdue Reject need no particular signer. The keeper (`off-chain/src/keeper.ts`) plans what is due from chain state alone, sends one transaction a round, and has no power a visitor lacks. If it stops, every button it presses is still on the project page.

More in [docs/DESIGN.md](docs/DESIGN.md).

### Size and cost on preprod

Measured on preprod, with the script read from its reference output ([testing report](docs/TESTING_REPORT.md#with-the-reference-script)):

| Transaction | Size | Fee | Before the reference script |
|---|---|---|---|
| Pledge 5 ADA (runs no script) | 427 bytes | 0.17 ADA | the same |
| Cancel a pledge | 469 bytes | 0.32 ADA | 9,358 bytes, 0.57 ADA |
| Batch 8 pledges | 2,578 bytes | 0.66 ADA | 11,472 bytes, 0.92 ADA |

A batch of 8 uses 17.3% of the per-transaction memory limit, and each extra pledge about 1.9% more, so roughly 50 pledges fit in one batch. Every other step stays under 3% of the limits.

### Tests

| Layer | Command | What it covers |
|---|---|---|
| Validator | `just test-on-chain` | 109 Aiken tests: 104 that each break one rule, 12 of them for projects raising a token, and 5 property tests on random amounts, 100 cases each per run. |
| Library | `just test-off-chain` | 61 unit tests: datum round trips, money math, metadata, Settings, committees (including a real preprod committee vote), the keeper's plan, share balances. |
| End to end | `just test-integration` | A fresh Yaci devnet with seven wallets runs four whole projects: one delivers, one stops halfway and refunds 18 and 42 ADA while the protocol is paused, one is reviewed by a 2-of-3 committee, one raises a test dollar. The keeper finalizes. |
| Web app | `just test-frontend` | 38 tests: money math per currency, the launch-form rules, reviewer records, the chain-proxy allowlist. |
| Preprod | by hand and by script | 6 projects with separate wallets for creator, backers and reviewers: 4 on the first contract version (one reviewed by a 2-of-3 committee) and 2 in tUSDM on the current one. Also the keeper on a schedule, the web app's chain proxy, and a real Lace wallet in Chrome. Every transaction is listed in the [testing report](docs/TESTING_REPORT.md). |

`just test` runs the first four in order. Recording the Lace walkthrough found one bug the scripted tests had missed (a balance counted twice); it was fixed with a test.

### Security

Two internal reviews, written up in [docs/SECURITY_REVIEW.md](docs/SECURITY_REVIEW.md). The first found seven problems in the validator, all fixed before preprod, each with a test that guards it. The second, after committees and the keeper, found none serious in the validator and eight in the library, command line and web app, two of them high (blind committee signing, an unverified committee display). All eight were fixed.

What Tranche trusts, and where its protection stops:

- **The reviewer** is trusted to judge honestly. Committees and the public record lower the risk; they do not remove it. A creator may name themselves reviewer, and the project page says so.
- **The protocol admin** can pause new launches and batches, and set the fee for new projects, up to 5%, after a one-hour delay. The admin cannot touch money already in a project. The admin key is a single key today.
- **No external audit yet,** and contracts-library 0.2.0 is pre-release. See [Status](#status).

### Repository

| Folder | What is in it |
|---|---|
| `on-chain/` | The Aiken validator (`validators/campaign.ak`, `lib/tranche/`) and its 109 tests (`validators/campaign.test.ak`). Builds `blueprint/plutus.json`. |
| `off-chain/` | The TypeScript library (MeshJS): `tranche.ts` builds every transaction, `settings.ts` drives Settings, `committee.ts` sets up and signs for committees, `keeper.ts` plans the housekeeping, `cli.ts` is the command line. `deployments/` records every deployment and preprod run. |
| `frontend/` | The Next.js web app: pages in `src/app/`, chain reads, the proxy allowlist and the keeper route in `src/server/`, rules mirrored from the validator in `src/lib/terms.ts`. |
| `devnet/` | The Yaci devnet used by the end-to-end test. |
| `spec/` | The protocol specification: every rule the validator enforces, and the tests that cover it. |
| `docs/` | Design, security review, testing report, self-assessment, notes on the dev stack, and the business model. |
| `pitch/` | The business pitch and the product deck, as PDF. |

### Built here, and built on

Everything in this repository after its first commit was written during the hackathon, from 10 to 13 December 2026.

**Written for Tranche:** the validator and its tests; the transaction library and command line; the committee set-up and signing flow; the keeper; the web app, with its chain proxy, reviewer records, launch form and share cards; the deployments to preprod and mainnet; the specification and the docs.

**Used as it is, not modified:**

| Work | Used for |
|---|---|
| [cardano-init](https://github.com/input-output-hk/cardano-init) | The first commit is its scaffold (`--contracts-library`, Yaci devnet): the component layout, Justfiles, the `.env` seam, the blueprint contract and `AGENTS.md`. The generated gift-card example was replaced by Tranche. |
| [contracts-library](https://github.com/input-output-hk/contracts-library) 0.2.0 | Settings (`settings_typed`), linear vesting and the smart wallet, through `input-output-hk/contracts-library-aiken` on chain and `@contracts-library/meshjs` off chain. Settings and vesting run as the library's precompiled validators. |
| [Aiken](https://aiken-lang.org) and its stdlib | The validator's language and standard library. |
| [MeshJS](https://meshjs.dev) 2.0.1 | Transaction building, CIP-30 wallets and providers. |
| [Next.js](https://nextjs.org), React | The web app. |
| [Yaci DevKit](https://devkit.yaci.xyz) | The local devnet for the end-to-end test. |
| Newsreader and Be Vietnam Pro | Fonts, under the SIL Open Font License. |
| [Pexels](https://www.pexels.com) photos | Illustrations on the site, each listed in `frontend/public/img/CREDITS.md`. |

What got in the way while using cardano-init and contracts-library, with the issues filed upstream, is in [docs/DEVX_NOTES.md](docs/DEVX_NOTES.md).

## Read more

- [Specification](spec/tranche.md): actors, tokens, the state machine, and the ten invariants with the tests that cover them.
- [Design](docs/DESIGN.md): why the system is shaped this way, and its trade-offs.
- [Security review](docs/SECURITY_REVIEW.md): what was found, how it was fixed, and what remains.
- [Testing report](docs/TESTING_REPORT.md): every test layer, and every preprod transaction with its size and cost.
- [Notes on the dev stack](docs/DEVX_NOTES.md): what worked and what got in the way building on cardano-init, ContractsLibrary, Aiken, MeshJS and Yaci, with suggested fixes.
- [Self-assessment](docs/SELF_ASSESSMENT.md): where the project stands, including its gaps.
- [Business model](docs/BUSINESS.md) and the [business pitch (PDF)](pitch/Tranche-business-pitch.pdf): who pays, how Tranche earns, and why now. The earlier [product deck (PDF)](pitch/Tranche-pitch.pdf) walks through the product.

## Status

Tranche runs on preprod with test ADA and tUSDM, and the same contract has been on mainnet since 13 December 2026. The contract has 109 tests (5 of them property tests on random inputs) and an internal security review, but no external audit yet, and contracts-library 0.2.0 is itself pre-release. The mainnet app says so at the pledge and launch steps, before anyone signs. An external audit, a multisig for the protocol admin key and per-project caps come before Tranche is offered to outside creators or larger amounts ([what is left](docs/SECURITY_REVIEW.md#before-mainnet-is-opened-up)).

## Credits

Built on [Aiken](https://aiken-lang.org), [MeshJS](https://meshjs.dev), IOG's [contracts-library](https://github.com/input-output-hk/contracts-library) and [cardano-init](https://github.com/input-output-hk/cardano-init), with [Yaci DevKit](https://devkit.yaci.xyz) for local testing. The full list of what Tranche reuses, and how, is in [Built here, and built on](#built-here-and-built-on).
