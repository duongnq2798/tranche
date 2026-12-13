# Business model

## Who it is for

**Creators** who raise money in public and need backers to trust them before anything is delivered:
- open-source and dev-tool builders;
- community and impact projects (energy, education, local co-ops);
- small studios funding one product.

**Backers** who would give more if they did not have to bet everything on day one.

**Funders who already pay by milestone** and do the bookkeeping by hand: grant programmes, DAOs and treasuries.

**Reviewers.** People and organisations who already judge delivery (grant committees, technical auditors, community moderators) can be named as a campaign's reviewer.

## The problem, in numbers

- **Backers carry the delivery risk alone.** On a typical crowdfunding platform the creator receives the whole sum when the campaign ends. If the project stalls, backers have no recourse.
  - In a study of about 48,500 Kickstarter projects, "over 75% deliver products later than expected" ([Mollick 2014, *Journal of Business Venturing* 29:1–16](https://leeds-faculty.colorado.edu/bhagat/Dynamics-of-Crowdfunding.pdf)).
  - A Kickstarter-commissioned survey of 47,188 backers of 30,323 projects found that about 9% of funded projects never delivered their rewards, within a likely range of 5% to 14% ([Mollick 2015, "Delivery Rates on Kickstarter"](https://repository.upenn.edu/mgmt_papers/210); [CNBC report](https://www.cnbc.com/2015/12/10/9-percent-kickstarter-projects-fail-to-deliver.html)).
- Cardano's own DeFi audit, quoted at the hackathon kickoff (AlphaGrowth), scores "Multisig & treasury" at 43.8 of 100. That category sits among the weakest on the chain: tooling for holding shared money under rules is thin.
- **Milestone payment is already how serious funders work, including on Cardano.** Project Catalyst has paid funded projects by milestone since Fund 10: a project submits a "Proof of Achievement" and reviewers check it before the next payment ([Catalyst docs](https://docs.projectcatalyst.io/previous-funds/fund10-docs/project-onboarding/funded-proposers-fp/statement-of-milestones/how-to-use-the-milestone-module-in-f10/what-is-proof-of-achievement-poa)). Its 2025 report counts about 208 million ADA distributed to 2,091 funded projects ([Catalyst Horizons 2025](https://projectcatalyst.io/reports/horizons2025.pdf), data to January 2025).
- What is missing is a way to do it **without an intermediary holding the money**: today the funder's treasury keeps the funds and pays by hand. Tranche keeps the same review step, but the contract holds the money and backers' refunds need nobody's permission.

## How Tranche earns

**A fee on released money: 1% of each approved tranche.**

- It is charged only when a milestone is approved and money actually moves to the creator. A campaign that fails pays nothing, so backers' refunds are never reduced by a fee.
- It is set in the protocol's Settings, copied into each campaign at launch, and capped at 5% by the contract itself. A creator knows the exact fee before launching, and it cannot change for that campaign.
- It is paid on-chain to the fee address in the same transaction as the release. No invoicing, no custody.

| Example | Raised | Fee at 1% |
|---|---|---|
| A community project | 5,000 ADA | 50 ADA over its life |
| A dev-tool grant round | 100,000 ADA | 1,000 ADA |
| 50 campaigns a month averaging 10,000 ADA | 500,000 ADA a month | 5,000 ADA a month |

These are illustrations of the mechanism, not forecasts.

**Later revenue, in order:**

1. **Reviewer marketplace.** Reviewers set their own fee per milestone, written into the campaign terms; Tranche takes a small share. Good reviewers build a public record on-chain (every decision and note is in a transaction), which is the trust signal backers look for.
2. **Notifications.** Telling backers and reviewers when something needs them: a review date coming up, a pledge added, refunds open. The keeper that adds pledges automatically already runs on the hosted app; the contract stays permissionless, so the service is convenience.
3. **White-label for grant programmes.** A DAO or foundation runs its own Settings instance (its own fee address and limits) and uses Tranche to pay grantees by milestone, with refunds to the treasury built in.

## Why a backer, creator or funder would choose it

- **Backers** risk only the part that has been approved. A missed goal, a rejected milestone or a late review returns their share, automatically and pro rata.
- **Creators** can raise more, earlier, because the promise is enforced instead of asserted. Payouts stream over days instead of arriving as a lump sum, which reads as accountability.
- **Funders** get the audit trail for free: every pledge, approval, rejection and refund is a public transaction.

## Costs

- **No servers holding money, no database.** Campaign data is the chain; campaign text is transaction metadata.
- **Hosting the web app:** a static-plus-serverless deployment (Vercel today) and a chain data provider (Blockfrost, Demeter or Koios).
- **The keeper's fees:** it pays the network fee for each batch, finalization and overdue rejection, about 0.35–0.45 ADA each. A busy project needs a batch per few minutes of new pledges, not one per pledge.
- **The large cost is security:** an external audit before Tranche is offered to outside creators on mainnet, and audits of each contract change.

## Go to market

1. **Cardano builders first.** Dev-tool and open-source teams who already apply for grants, starting with teams from this hackathon and the Cardano developer community.
2. **Grant programmes and DAOs.** A Settings instance per programme turns Tranche into their payout rail.
3. **Creator communities in Vietnam and Southeast Asia,** where the team is based. The app's copy is written in plain words for people new to crypto, so the product can be explained without saying "UTxO".

## Milestones for the business

| When | What |
|---|---|
| Hackathon (Dec 2026) | Contract, library, web app live on preprod; full lifecycle run on preprod; review committees; the keeper running on a schedule; the same contract deployed on mainnet on 13 December, raising in ADA or USDM |
| Q1 2027 | External audit; 5 pilot campaigns on preprod with real reviewers; committee signing in the browser |
| Q2 2027 | Mainnet opened to outside creators after the audit, with a low per-campaign cap; first grant-programme partner |
| H2 2027 | Reviewer marketplace; white-label Settings for programmes |

## Risks

- **Reviewer quality is the product.** A bad reviewer approves bad work. Mitigation: a public decision record, committees (M-of-N), and showing clearly when a creator reviews themselves.
- **Smart-contract risk.** The mainnet contract is not audited yet, and the app says so before anyone signs. Mitigated by an external audit before mainnet is opened to outside creators, and caps per campaign when it is. See [SECURITY_REVIEW.md](SECURITY_REVIEW.md).
- **Regulation.** Pledges are designed as donations with a refund right, not investments: a share token only claims back unreleased money and carries no profit share. How each market treats this still needs legal advice before mainnet is opened to outside creators.
