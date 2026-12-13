# Testing report

Three layers of tests, plus runs on preprod. Everything below can be re-run: the commands are given with each section.

## Summary

| Layer | What | Result |
|---|---|---|
| Validator (Aiken) | 109 tests: 104 one per rule (12 of them for campaigns that raise a token), most building a transaction that breaks exactly that rule, and 5 property tests that run the validator on transactions built from random amounts (100 cases each per run) | 109 passed |
| Off-chain library | 61 unit tests (CBOR round trips, campaign currencies and datums written before them, money math, metadata and its cover names, Settings, committees, checking a committee vote on real preprod transactions, which orders a batch can take, the keeper's plan, share balances a wallet has not caught up with) | 61 passed |
| End to end on a devnet | 1 test: four full campaigns on a Yaci devnet with seven wallets, one reviewed by a 2-of-3 committee and one raised in a test dollar; the keeper finalizes all four | passed in 426 s |
| Web app | 38 tests: the money math, amounts in each campaign's currency, the launch-form rules (committees and date limits included), whose note a decision is, reviewer records (approved, rejected, missed, self-review), which cover a project shows, display helpers, wallet names, the chain proxy allowlist, the facts and links on the home page | 38 passed |
| Preprod, raised in tUSDM (current contract) | Two campaigns in Moneta's test dollar, four wallets: one paid out, one refunded | 18 transactions confirmed; every payout, fee and refund in tUSDM |
| Preprod lifecycle (first contract version) | Two campaigns, four wallets, every action, real ledger | 20 transactions confirmed; balances as expected |
| Preprod, through the web app's chain proxy | Pledge, cancel, 8 pledges, one batch of 8 | 11 transactions confirmed; found and fixed one proxy bug |
| Preprod, with the reference script | The same run, reading the script instead of carrying it | 11 transactions confirmed; Tranche transactions 4–20 times smaller |
| Preprod, over Koios with no key | Pledge, cancel, pledge, batch | 4 transactions confirmed |
| Preprod, reviewed by a committee | A 2-of-3 committee set up, a project launched under it, backed, finalized, milestone 1 approved by two members | 8 transactions confirmed; the committee's wallet unchanged |
| Preprod, the keeper | A pledge left waiting, locally and on the live site | batched by the keeper (62 s on the live site); calls without the secret refused |
| Preprod, committee CLI | A vote built by one wallet, signed by two members in turn from a file | same transaction hash at every hand-off; held, not submitted |

`just test` with `CARDANO_INIT_REQUIRE_DEVNET=1`, run on a fresh clone of the GitHub repository, ran every layer except the preprod runs in one go: on-chain check, off-chain tests, frontend type-check and tests, then the devnet integration test. It ended with "All tests passed". Machine: a Linux VPS (Ubuntu), Aiken 1.1.24, Node 22, Yaci DevKit 0.12.

```bash
CARDANO_INIT_REQUIRE_DEVNET=1 just test
```

## Validator

```bash
just test-on-chain     # aiken check: 109 tests passed (104 unit + 5 property tests at 100 cases each, so "Summary 604 checks"), 0 errors, 0 warnings
```

The tests live in `on-chain/validators/campaign.test.ak`. They are grouped by transition: launch, batch, finalize, cancel, approve, reject, refund, close, and the mint policy, then a campaign in a stablecoin: each step passes in dollars, and fails when ADA stands in for the dollars, when the stream carries a second token, or when the fee is paid in ADA. Each invariant in [spec/tranche.md](../spec/tranche.md) names the tests that cover it, and [SECURITY_REVIEW.md](SECURITY_REVIEW.md) maps each fixed finding to its test.

## Off-chain library

```bash
just test-off-chain
```

| File | Tests | Covers |
|---|---|---|
| `src/contract.test.ts` | 21 | campaign ids and token names; datum CBOR round trips, a campaign that raises a token included, and datums written before currencies existed read as ADA; release and refund math (each milestone's share less the fee, exact remainder at the last, pro rata refunds); launch terms; the script is bound to Settings and to the library vesting hash |
| `src/settings.test.ts` | 6 | the Settings NFT and address from a deployment; parameter round trips; the 5% fee cap |
| `src/committee.test.ts` | 9 | checking a real preprod committee vote (decision, campaign, milestone, fee payer); a committee's scripts and the reviewer value a campaign stores; frozen and changeable committees get different scripts; members and threshold read back from a Settings datum; a vote with fewer signatures than the threshold is refused, and repeated or non-member keys do not count |
| `src/keeper.test.ts` | 12 | which orders a batch can take (ADA, or ADA plus the campaign's own token, nothing else); which housekeeping is due: batches by nearest deadline, never for orders a batch would refuse, never while paused or too near the deadline; finalize only past the deadline and its margin; end a review only past its date; nothing for failed or completed campaigns; batches before finalizations before late reviews |
| `src/shares.test.ts` | 5 | share balances: the chain's view before the wallet's, an output counted once, spent outputs dropped, the wallet's other addresses kept, a fallback when the chain cannot be read |
| `src/metadata.test.ts` | 8 | cover names; 64-byte chunking that never splits a character; campaign and note round trips; junk and control characters are dropped |

## End to end on a devnet

`src/contract.integration.test.ts` runs on a fresh Yaci devnet with seven wallets: the protocol admin, a creator, a reviewer, two backers and two more committee members.

- **Campaign A succeeds.** Two backers pledge. A pledge is cancelled, and a stranger's attempt to cancel it is refused. Anyone batches. Finalize is refused before the deadline, then succeeds. The creator's attempt to approve in the reviewer's place is refused. The reviewer approves milestone 1 with a note; the creator claims the vested stream; milestone 2 is approved. The creator closes the campaign.
- **Campaign B fails.** Milestone 1 is approved; a stranger's early reject is refused; the reviewer rejects milestone 2. The protocol is then **paused** through Settings (propose, wait, apply), and both backers still refund: 18 ADA and 42 ADA, exactly their pro-rata share of the 60 ADA left. The creator closes the campaign.
- **The keeper finalizes.** After the deadline, three keeper rounds each send exactly one transaction, a finalization, and then the keeper finds nothing left to do: no batch is due and no review is late.
- **Campaign D raises in a test dollar.** The creator mints 1,000 tUSD and gives each backer 100. They pledge 60 and 50 dollars; a backer batches. The reviewer approves milestone 1: the fee (0.44 dollars) goes to the protocol, and 43.56 dollars stream to the creator, who claims them in dollars. Milestone 2 is rejected, and the backers take back 36 and 30 dollars, exactly their share. The creator closes the campaign.
- **Campaign C is reviewed by a committee.** The reviewer sets up a 2-of-3 committee with two more members. One member's signature alone is refused, and so is the reviewer's own key acting as a single reviewer. Two members approve milestone 1 (12 of 30 ADA released); a different pair rejects milestone 2 before its date. The committee's wallet holds exactly what it held before both votes. The backer refunds the 18 ADA left and the creator closes the campaign.

```bash
just test-integration
```

## On preprod: raised in a stablecoin

`off-chain/scripts/preprod-stablecoin.ts` ran two projects in tUSDM, Moneta's test USDM, on the current version of the contract (the deployment in the README). The creator's wallet claimed 1,000 tUSDM once from Moneta's faucet and sent each backer the dollars they pledge. tUSDM is a CIP-68 fungible token (policy `e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c9`, name `0014df10745553444d`) with 6 decimals. Goal: 100 tUSDM for each project. The full log is `off-chain/deployments/preprod-stablecoin.json`.

- **Setup.** The creator funds the two backers in ADA and tUSDM [`7796fa5f588d…`](https://preprod.cardanoscan.io/transaction/7796fa5f588d7889c5e9a7f1cabdd436d68946b374c2bded86656a19a4434d15), then launches project D [`97ee1a493b11…`](https://preprod.cardanoscan.io/transaction/97ee1a493b116923746120b2ef73221ac51c932d2894eb7400d6849c399394e7) and project E [`26fe2c431c21…`](https://preprod.cardanoscan.io/transaction/26fe2c431c216da3c0ffccde57dba526adeae26e961a20ac1ff17909038dffd0).
- **Pledges.** Alice pledges 60 and Bob 50 tUSDM to D ([`97952a2e104e…`](https://preprod.cardanoscan.io/transaction/97952a2e104e946b6763b2088e2646475a23f18f5c0294bc359de229a9ebda23), [`53219ac528ab…`](https://preprod.cardanoscan.io/transaction/53219ac528aba10d6e75d4a0733316be15803f2347e0a7b390736c2e44ac94fe)); Alice 30 and Bob 70 to E ([`d00d0e7c1ff3…`](https://preprod.cardanoscan.io/transaction/d00d0e7c1ff39cb4fcfa7b42cae62c32d2f3f113055ccef289d4af58a20c6778), [`36a46cf2c24d…`](https://preprod.cardanoscan.io/transaction/36a46cf2c24d4475c4061850562fdd7f22fc39dd1aa4595778d0ba0a2e541235)). A backer batches each project's orders ([`07b37c33c673…`](https://preprod.cardanoscan.io/transaction/07b37c33c673aae55e6c974692c37748e08a0be1bbfed3256ec3f358403ae8e7), [`14253a7a6c93…`](https://preprod.cardanoscan.io/transaction/14253a7a6c933056067af2401f173c4e36ea54930f103b3be573520c233ed98b)).
- **Both reach the goal.** After the deadline both are finalized ([`8e04fdadf5b8…`](https://preprod.cardanoscan.io/transaction/8e04fdadf5b886156883fabc386aee8046e706748bf8f433594df5327688dab8), [`34de68bb5752…`](https://preprod.cardanoscan.io/transaction/34de68bb575238e22e47b48eec752da94f0b03c618fc829a9f0ed718b0a492ef)).
- **D delivers.** The reviewer approves milestone 1 [`c5bccac048f7…`](https://preprod.cardanoscan.io/transaction/c5bccac048f7b64426e0e0cfda046e28968d9a5453cf878be4efa3f7f1577f60): 40% of 110 tUSDM is 44, the 1% fee (0.44) goes to the protocol, and 43.56 tUSDM stream to the creator, who claims 43.56 tUSDM [`740fd697cf7e…`](https://preprod.cardanoscan.io/transaction/740fd697cf7e13721439e1f371cbb7105df2309ac22d421e767f9f0e009d39c9). The reviewer approves milestone 2 [`1cda3aa2c751…`](https://preprod.cardanoscan.io/transaction/1cda3aa2c751afdfe33b99db5bf11e4041fe26a13b61b2c280d5ec7ebb3d12ed). The project ends completed: all 110 tUSDM released, nothing left in the contract.
- **E stops halfway.** Milestone 1 is approved [`07db286eb4b6…`](https://preprod.cardanoscan.io/transaction/07db286eb4b65981d879aebfce52c85682e5bd0c48d65b1c76f276be92ab3094), milestone 2 is rejected [`a82b07c79d88…`](https://preprod.cardanoscan.io/transaction/a82b07c79d8899f695998d62105916ebcb47b57e9c12681cc5bd3dbe2e0aa08f). The 60 tUSDM not paid go back in proportion to the pledges: Alice takes 18 [`9af259441d49…`](https://preprod.cardanoscan.io/transaction/9af259441d497e9780dc34f40b879451331e88e6a076f9385551a5b9ba180a7d) and Bob 42 tUSDM [`15559cd62219…`](https://preprod.cardanoscan.io/transaction/15559cd62219fbbdfb5f9bed4d25456a1b6cbcb413338a6bd2a8aafcf5342d6f).

Every payout, fee and refund moved tUSDM; ADA appeared only as the minimum each output needs and as order deposits.

## On preprod: the full lifecycle

The preprod runs in this section and the next four used the first version of the contract (policy `b14f8cea422e244d0ca58e0c9465993047bfc3fcda055d908b918d72`), before projects could choose their currency. The current version shares its Settings instance; its own preprod run is the one above, "On preprod: raised in a stablecoin".

`off-chain/scripts/preprod-lifecycle.ts` ran every action of the protocol on preprod against the deployment in the README, with four separate wallets: the creator (the deploy wallet), a reviewer, and two backers. Each hash below links to the transaction; the full log is `off-chain/deployments/preprod-lifecycle.json`.

- **Campaign A** `a58e78b1c644…` completed: 110 ADA raised, 110 ADA released in two milestones.
- **Campaign B** `d87e65447d3d…` failed at milestone 2: 40 ADA released, then the backers took back the other 60 ADA, exactly 30:70 like their shares. Pool and shares ended at 0.

```bash
cd off-chain && npx tsx scripts/preprod-lifecycle.ts
```

| Step | Signed by | Transaction | Size (bytes) | Fee (ADA) | Memory / CPU of the per-tx limit |
|---|---|---|---|---|---|
| Fund the three test wallets | creator | [`acf61dc31e0e…`](https://preprod.cardanoscan.io/transaction/acf61dc31e0efa4b17c90044dd419a1f24b38a5c7b075d6dc7849c2d0179e4a2) | 618 | 0.18 | — |
| Launch A: goal 100 ADA, milestones 40% / 60% | creator | [`d87e65447d3d…`](https://preprod.cardanoscan.io/transaction/d87e65447d3d67096572130609c0a2b8dcdb6755c4eb53abd10d1d3c14719055) | 10,422 | 0.65 | 2.5% / 1.6% |
| Launch B: same terms | creator | [`a7cdeb11316d…`](https://preprod.cardanoscan.io/transaction/a7cdeb11316d80db0f12ef9a9e798fdfef5fdfa95502c4fda3fb1436b31b0f66) | 10,465 | 0.65 | 2.5% / 1.6% |
| Pledge order, 60 ADA to A | backer 1 | [`372ac1362365…`](https://preprod.cardanoscan.io/transaction/372ac1362365317a48be6fdd711ca8afa8ef61ab7d8c5a953237eb55ad875c45) | 427 | 0.17 | — |
| Pledge order, 50 ADA to A | backer 2 | [`652dd400ec86…`](https://preprod.cardanoscan.io/transaction/652dd400ec86aec84993da8855635f19289fd5aaf6a2748ea7edfde9a8e0f9c0) | 427 | 0.17 | — |
| Pledge order, 30 ADA to B | backer 1 | [`1bb02ab9942b…`](https://preprod.cardanoscan.io/transaction/1bb02ab9942b12a5ef820f5970770f7e2448d97ed9c23a429baef7b36584a560) | 427 | 0.17 | — |
| Pledge order, 70 ADA to B | backer 2 | [`84fd671db62c…`](https://preprod.cardanoscan.io/transaction/84fd671db62cb30328fc2de7839eda0329c6ebb38e530a7d4c5d7f4253625371) | 427 | 0.17 | — |
| Pledge order, 10 ADA to A | backer 1 | [`376698d1127a…`](https://preprod.cardanoscan.io/transaction/376698d1127a2fb1d03620f6cb3b13fc97cb3378671856f33c97ed4e3cb194c9) | 427 | 0.17 | — |
| Cancel that 10 ADA order before it is batched | backer 1 | [`5a3e002dd1d8…`](https://preprod.cardanoscan.io/transaction/5a3e002dd1d8a110d5c4933926c13bf8a52c2e7a5ffe0416a578cd25a1b01784) | 9,358 | 0.57 | 0.4% / 0.2% |
| Batch A: 2 orders in, 110 shares out | backer 2 (anyone) | [`dd2ce963dd24…`](https://preprod.cardanoscan.io/transaction/dd2ce963dd24312c0ac91354e958afdb6f947a3bf96f8cc285ba56bf4cf3df7e) | 10,332 | 0.70 | 6.1% / 3.9% |
| Batch B: 2 orders in, 100 shares out | backer 2 (anyone) | [`4a46a73f0dcf…`](https://preprod.cardanoscan.io/transaction/4a46a73f0dcfa461b266bc0b4487fc61b78ffdf571760c499f4953b06285c577) | 10,332 | 0.70 | 6.0% / 3.8% |
| Finalize A after the deadline: goal met | backer 1 (anyone) | [`aa94eded62f9…`](https://preprod.cardanoscan.io/transaction/aa94eded62f95f675d6de8221f57301403f9fd45847ab4bdfb3d760d2c40e65b) | 9,824 | 0.60 | 1.1% / 0.8% |
| Finalize B: goal met | backer 1 (anyone) | [`cf4aa19844de…`](https://preprod.cardanoscan.io/transaction/cf4aa19844decb8d8adc97ea06246c8bb83e2e5db2fb54a9f4138bcc45149d0b) | 9,818 | 0.60 | 1.1% / 0.8% |
| Approve A milestone 1 with a note: 44 ADA to a vesting stream, fee to the fee address | reviewer | [`41112d685007…`](https://preprod.cardanoscan.io/transaction/41112d685007465f3916469f276a2093f6260646290c3f1b1a50bb983ed2145d) | 10,217 | 0.64 | 2.2% / 1.5% |
| Approve B milestone 1: 40 ADA to a vesting stream | reviewer | [`a2f19ad06b99…`](https://preprod.cardanoscan.io/transaction/a2f19ad06b9995842ed38404b9935388ce3fc8d72177be11540415a4f9615611) | 10,181 | 0.64 | 2.3% / 1.5% |
| Claim A's first stream after it vested | creator | [`5c08677566ca…`](https://preprod.cardanoscan.io/transaction/5c08677566ca12f1f4e386a3727afd58845432947150d60b0ea17360926deacc) | 2,261 | 0.26 | 0.4% / 0.3% |
| Approve A milestone 2: the remaining 66 ADA; A completed | reviewer | [`a14934478fe8…`](https://preprod.cardanoscan.io/transaction/a14934478fe8cd04afb22a6c9d11eb2fe87c12eaeac46a6c537e73eb773370b0) | 10,175 | 0.64 | 2.3% / 1.5% |
| Reject B milestone 2 with a note; B failed | reviewer | [`1b8248174bec…`](https://preprod.cardanoscan.io/transaction/1b8248174becb58eab18e8b553bda3219dfbc1c06f8288f7dc4ae82722d78e1f) | 9,952 | 0.61 | 1.2% / 0.9% |
| Refund from B: burns 30 shares, gets 18 ADA | backer 1 | [`b9dfa4f9aced…`](https://preprod.cardanoscan.io/transaction/b9dfa4f9acedf398c703fe91a830cc0b08f712d68dd599981624b2adf669dc18) | 9,905 | 0.62 | 1.7% / 1.1% |
| Refund from B: burns 70 shares, gets 42 ADA (the rest of the pool) | backer 2 | [`f0acb17773d7…`](https://preprod.cardanoscan.io/transaction/f0acb17773d7a0b62532e74b388bec864f63bd6f243a8a0eb70ad33faf38f692) | 9,899 | 0.62 | 1.8% / 1.2% |

What the numbers show:
- Every Tranche transaction in this run is about 9.4–10.5 KB, under the 16 KB limit. Most of that is the validator itself (8.9 KB), carried in each transaction. The script has since been published as a reference script; see "With the reference script" below for the same steps at a fraction of the size.
- Fees are 0.57–0.70 ADA per Tranche action; a pledge order, which runs no script, costs 0.17 ADA.
- Execution stays far under the limits: a batch of 2 orders uses 6% of the memory limit; any other action under 3%.
- Pledge orders are plain payments to the script; no script runs until they are batched or cancelled.

## On preprod: a committee reviews

`off-chain/scripts/preprod-committee.ts` ran a project reviewed by a 2-of-3 committee. The committee is the reviewer wallet of the lifecycle run plus two new wallets that only sign and hold nothing. Its membership is frozen. The full log, with the committee's deployment, is `off-chain/deployments/preprod-committee.json`.

- **Committee** id `abe52cd1609e7659b4e3f07f596feb53e76cb4bcf8c753b028e87ab2` (the policy id of its wallet NFT), any 2 of 3 members.
- **Project** `5e6f0844f041…`: 55 ADA raised, milestone 1 approved by two members, 27.5 ADA released, 27.5 ADA held for backers. Milestone 2 stays open for review until 23 December 2026.

```bash
cd off-chain && npx tsx scripts/preprod-committee.ts
```

| Step | Signed by | Transaction | Size (bytes) | Fee (ADA) |
|---|---|---|---|---|
| Top up the reviewer and a backer | creator | [`5e6f0844f041…`](https://preprod.cardanoscan.io/transaction/5e6f0844f0417df83081ba3f43fed5a85516194d6d212e6595dff29de699fe64) | 571 | 0.18 |
| Set up the committee: its Settings and its wallet, in one transaction | reviewer (admin) | [`a95ba81a2aad…`](https://preprod.cardanoscan.io/transaction/a95ba81a2aadcb9cfc9eadc2e5ea357f78ad56654e1f0687c0ce17e05abcea09) | 9,436 | 0.59 |
| Launch the project, reviewer = the committee | creator | [`603c278398da…`](https://preprod.cardanoscan.io/transaction/603c278398da9e4886d6773fab10cada207f4740fbe9e2171cfe3fcc710e83df) | 1,628 | 0.40 |
| Pledge 30 ADA | backer 1 | [`8f998a92d74f…`](https://preprod.cardanoscan.io/transaction/8f998a92d74ffceb5b26b887457009c666d66297a141dfd3cec4cf3d99ad508b) | 427 | 0.17 |
| Pledge 25 ADA | backer 2 | [`c065ca0fb644…`](https://preprod.cardanoscan.io/transaction/c065ca0fb6444eda622417521f2cd550e55d48d5e3f0725106b3576f8afc8610) | 427 | 0.17 |
| Batch both pledges | backer 2 | [`04d68062eb61…`](https://preprod.cardanoscan.io/transaction/04d68062eb61df42b4c695e39c2585fe31b73aefd04ae99d3f2fa81d2254d4fa) | 1,442 | 0.44 |
| Finalize after the deadline | backer 1 | [`7f562a80d410…`](https://preprod.cardanoscan.io/transaction/7f562a80d41066f681bebc3cfb883823a59adb074eb9d9a771732f03b5261f8e) | 941 | 0.35 |
| Approve milestone 1 | 2 of 3 members | [`f041939d3e38…`](https://preprod.cardanoscan.io/transaction/f041939d3e380fb9bdedfca364353d2399ec87acecd0376255cab79005fcdff8) | 7,594 | 0.70 |

The approval is larger than a single reviewer's because the smart wallet's script travels in the transaction. Publishing it as a reference script, as Tranche's own is, would shrink it.

**The CLI hand-off.** `committee-vote` built an approval of milestone 2 with the creator's wallet paying, and wrote it to a file. The reviewer ran `committee-sign` on the file, then the second member ran `committee-sign --hold`. The transaction hash was the same at every step, the CLI reported every signature collected, and the file was deleted unsent, so milestone 2 is still open.

## On preprod: the keeper

The web app's `/api/keeper` route ran against preprod from a local production build, with a new keeper wallet funded with 100 test ADA (log: `off-chain/deployments/preprod-keeper.json`).

1. A backer pledged 5 ADA to the public test project and left it waiting: [`8153be7b2247…`](https://preprod.cardanoscan.io/transaction/8153be7b2247d86efdfbdfaa646d9a0161fdd4dde86739f716ab94bd75288cb4).
2. A call with no `Authorization` header, and one with a wrong token, were refused with 401.
3. A call with the cron secret planned one task, "batch 1 pledge", and sent it: [`22abc58286d2…`](https://preprod.cardanoscan.io/transaction/22abc58286d2a0cebd091dfa508376b9fd6979cf93eb745be3044cf897c97a95), 1,248 bytes, 0.41 ADA fee, paid by the keeper.

**On the live site.** With `KEEPER_MNEMONIC` and `CRON_SECRET` set on the production deployment, a 5 ADA pledge ([`a73b9524b525…`](https://preprod.cardanoscan.io/transaction/a73b9524b525f76bfaf34e32cbf97e69a976c8a8dc97ea9a409e72d394ee1421)) was added to the pot by Vercel Cron 62 seconds after it confirmed, in [`8da59b6087ee…`](https://preprod.cardanoscan.io/transaction/8da59b6087ee06215566faa98251ed4b05cbdc1a34c77899898ffba5f39a4428), paid by the keeper's wallet (1,246 bytes, 0.41 ADA).

Before the pledge, `just -f off-chain/Justfile keeper --once` on the same deployment found nothing due and sent nothing.

## On preprod, through the web app's chain proxy

The browser never holds a provider key: it builds transactions with the same library and reaches the chain only through the app's `/api/chain`. To test that path without clicking through a wallet extension, `frontend/scripts/proxy-check.ts` ran the app's own `ProxyProvider` and the Tranche library against a production build of the app, with a mnemonic wallet in place of the CIP-30 wallet. It used 296 proxy calls.

On the public test project `7375843109…`:

| Step | Transaction |
|---|---|
| Pledge 5 ADA | [`0ebf8f7e5820…`](https://preprod.cardanoscan.io/transaction/0ebf8f7e5820a18c6f1f3821d13cf9d7cd68446084e085b5a0efd8358323d1c4) |
| Cancel it | [`7e068809f403…`](https://preprod.cardanoscan.io/transaction/7e068809f403063abebcd2cf59a090226a7d67c3937b53cf8f6280d8f8b75b2e) |
| Pledge 5 ADA eight times | [`57224bba64d1…`](https://preprod.cardanoscan.io/transaction/57224bba64d14a1e2582cc5739f0539f483a0b6207691aa58e5d07ab1a0576f6), [`fb5fe96b94d0…`](https://preprod.cardanoscan.io/transaction/fb5fe96b94d0192bbbaa8beb9b26b7a3c272e0e14d08127937cba7b327af8d53), [`6bdebc9ca04a…`](https://preprod.cardanoscan.io/transaction/6bdebc9ca04a583f73cf08b3eec02fbb7541670f98363e497e3e72abcaf55323), [`f388a2c89124…`](https://preprod.cardanoscan.io/transaction/f388a2c891249fce53e0b5ccfae6e4b854ea57e5d9c6d2b67b8f9a7a052dcb53), [`88f2f077f4ea…`](https://preprod.cardanoscan.io/transaction/88f2f077f4ea4fe780e99d19a13a960b5ae8900f082ba5ee5ee9cfbbb564f2f8), [`e549ce0ba1a3…`](https://preprod.cardanoscan.io/transaction/e549ce0ba1a3cd34e895c6ca66cb6f59bcd1fce4f054b07ff2e693f1b05c25b9), [`98b575f98897…`](https://preprod.cardanoscan.io/transaction/98b575f9889730514c5ebad73ef9fb08229611839f694d24ff3ec334474764d1), [`36d119371ced…`](https://preprod.cardanoscan.io/transaction/36d119371ced574ac88fbd3f765649eb24d6d252b592325fe779e1a500d7673e) |
| **Batch all 8 orders in one transaction** | [`832786c449eb…`](https://preprod.cardanoscan.io/transaction/832786c449eb53255ac9030db7a41b29293c790f7c6e7b1c1c2786718adc53b4): 11,472 bytes, 0.92 ADA, 17.7% of the memory limit, 11.4% of the CPU limit |

The project's raised total went from 25 to 65 ADA, read back through the proxy.

**This run found a bug in the deployed app.** The proxy refused Mesh's `fetchProtocolParameters()` call. Mesh calls it with no epoch, JSON turns the missing argument into `null`, and the allowlist rejected `null`, so every wallet transaction from the browser would have failed before signing. The fix:
- treats `null` as "not given";
- moves the allowlist to `frontend/src/server/chain-allowlist.ts`;
- also stops inherited names such as `constructor` from passing the check;
- is guarded by `chain-allowlist.test.ts`.

The run above is from the fixed build.

**The same path over Koios.** The app also runs on Koios instead of Blockfrost, with no key at all, on Koios's free public tier. A production build started with only `KOIOS_URL=https://preprod.koios.rest/api/v1` set served the project list and pages, and a shorter proxy run went through it: [pledge](https://preprod.cardanoscan.io/transaction/69fd6a4c86357981de4e377cc8d80f403d7da9eb79344554c1afd86d05afc528), [cancel](https://preprod.cardanoscan.io/transaction/32cb27bfce87dcc65806f13cbfb92ea000b409b330ccd9c7742668e11434fe61), [pledge](https://preprod.cardanoscan.io/transaction/57da6d69c5bc8dfa49be645232efeafeeedbb92f839e12329f9f43fdd6364b26) and [batch](https://preprod.cardanoscan.io/transaction/356b73e99c3519cb20c91bb4e31d45d4b5127f1a602b89d567af162b9caec8fc) (`off-chain/deployments/preprod-proxy-check-koios.json`). Before this run the app required a Koios token; it now works without one.

## On preprod, from a browser wallet

A person pledged from Lace in Chrome, on a local production build of the app, against the same preprod deployment. They approved the connection and signed in Lace themselves.

| Step | Result |
|---|---|
| Pledge 5 ADA to the public test project | [`c2bd5755969c…`](https://preprod.cardanoscan.io/transaction/c2bd5755969c77f913ae2551b49378b9171759d330b5a22c3f5bd86fe5498416). The page showed the split (2 ADA for milestone 1, 3 ADA for milestone 2) and the 2 ADA deposit before signing. |
| The keeper batched it | 37 seconds later, in `619089c209cd…`. The wallet got its 2 ADA deposit back with 5,000,000 share tokens. The project's raised total went from 120 to 125 ADA. |
| My pledges | Shows "You backed 5 ADA". |

**This run found a bug.** For about two minutes after the batch, My pledges said "Nothing here yet". The shares were on chain, but the page read them only through the wallet, and Lace had not yet picked up an output that someone else (the keeper) sent it. Share balances now read the chain at the wallet's address and use that in place of the wallet's view of the address; the wallet still covers its other addresses (`off-chain/src/shares.test.ts`). A first version merged the two views and counted 25 ADA instead of 15 after a launch spent the output holding the shares, because Lace still listed the spent output; the test for that case came from this run. The same run fixed wallet names shown in lower case ("lace").

## With the reference script

After the runs above, the Tranche script was published once as a reference script, in transaction [`58ec58dc7812…`](https://preprod.cardanoscan.io/transaction/58ec58dc7812778f05b611edd1a01684d8c9050275e608a63259ef4a8f7a0202). Its output sits at `addr_test1wp8v2rexyjaxyppmaezyfz7fkwy059ewpde7l9xr4vhcp9qvrkvl0`, the address of a native script that is valid only before slot 0, so no transaction can ever spend it and take the script away. It holds 39.36 ADA, the minimum for an output carrying 8,927 bytes of script. Every transaction now points at that output instead of carrying the script (`scriptRef` in `off-chain/deployments/preprod.json`). The devnet end-to-end test runs this way too: it publishes the script first, and checks that a batch stays under 4 KB.

The proxy run was repeated with the reference script (`off-chain/deployments/preprod-proxy-check-ref.json`):

| Step | Before: size, fee | With the reference script: size, fee | Transaction |
|---|---|---|---|
| Pledge 5 ADA (runs no script) | 0.17 ADA | 427 bytes, 0.17 ADA | [`287f6f2bdfb3…`](https://preprod.cardanoscan.io/transaction/287f6f2bdfb3f3afebe838f04ceddf9d6acc14f5b12478f9ecb8515d0b5bdc3d) |
| Cancel it | 9,358 bytes, 0.57 ADA | **469 bytes, 0.32 ADA** | [`b2c63fb2544a…`](https://preprod.cardanoscan.io/transaction/b2c63fb2544abbdfdbd3f2b8a0cc5906472059b02dc987f4521437763d60f9c2) |
| Batch 8 orders | 11,472 bytes, 0.92 ADA | **2,578 bytes, 0.66 ADA** | [`feafeaf891ba…`](https://preprod.cardanoscan.io/transaction/feafeaf891ba0cc33ac5353e7828367ef82446da615ba020d8e3854f9ff61d61) |

The fee falls by 29–45%, not in line with the size, because the ledger charges for a referenced script by its size too. Execution units do not change (17.3% of the memory limit for the batch of 8).

### Batch size

| Orders in one batch | Size (bytes) | Memory of limit | CPU of limit |
|---|---|---|---|
| 2 | 10,332 | 6.1% | 3.9% |
| 8 | 11,472 | 17.7% | 11.4% |

Each extra order adds about 190 bytes and 1.9% of the memory limit. With the validator carried in each transaction, size was the binding limit, at roughly 30 orders per batch. With the reference script, memory is the limit, at roughly 50. The reference batcher takes 8 at a time.

## Known gaps

- **Browser wallets.** Lace was driven by hand for one pledge (above). Eternl was not tried, and no automated test drives a wallet extension; collateral handling differs between wallets. After a page reload Lace reports that the site is not connected, so the person clicks connect again (no new approval is asked).
- **No Playwright test** drives the pages with a mock CIP-30 wallet.
- **Committee signing in the browser.** Committees were tested through the library, the devnet test, the preprod run and the CLI. The web app shows committees and lets a creator set one up, but members cannot yet pass a half-signed transaction to each other in the browser.
- **The fee output.** A 1% fee below 1 ADA must still be paid as a 1 ADA output, the ledger's minimum. The campaign pays only the exact fee; the wallet that submits the approval (the reviewer) tops up the rest, up to 1 ADA per approval on tranches under 100 ADA.
