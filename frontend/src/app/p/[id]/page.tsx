import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_PARAMS, DEFAULT_PLEDGE_DEPOSIT } from "tranche-off-chain";

import { ProjectActions } from "@/components/actions/ProjectActions";
import { ChainProblem } from "@/components/ChainProblem";
import { PhaseTag, TrancheBar, Untrusted } from "@/components/bits";
import { Cover } from "@/components/Cover";
import { explorerAddress, explorerTx } from "@/lib/config";
import { coverFor } from "@/lib/covers";
import { approvedCount, dateOf, durationOf, money, milestoneName, percentRaised, phaseOf, relTime, segmentsOf, selfReviewed, titleOf } from "@/lib/view";
import { lastDecision, readCampaign, teamKey } from "@/server/campaigns";
import { committeeConfig, reviewerRecord } from "@/server/history";
import { network } from "@/server/provider";

export const revalidate = 15;

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  if (!/^[0-9a-f]{56}$/.test(id)) return { title: "Project" };
  const { campaign } = await readCampaign(id);
  return { title: campaign ? titleOf(campaign) : "Project" };
}

const DOT: Record<string, string> = { paid: "paid", back: "back", next: "next" };
const WORD: Record<string, string> = { paid: "Approved and paid", back: "Returned to backers", next: "Up for review", locked: "Locked", collecting: "" };

export default async function Project({ params }: Props) {
  const { id } = await params;
  const net = network();
  const valid = /^[0-9a-f]{56}$/.test(id);
  const { result, campaign: c } = valid ? await readCampaign(id) : { result: null, campaign: null };

  if (!c) {
    return (
      <main className="app-main" style={{ paddingTop: 140 }}>
        <div className="narrow">
          {result && !result.ok ? (
            <ChainProblem result={result} network={net} />
          ) : (
            <div className="empty">
              <h2>No live project here</h2>
              <p>It may have finished and been closed by its creator, or the link is mistyped.</p>
              <p>
                <Link className="btn btn-ink" href="/explore">
                  Explore projects
                </Link>
              </p>
            </div>
          )}
        </div>
      </main>
    );
  }

  const now = Date.now();
  const phase = phaseOf(c, now);
  const segs = segmentsOf(c);
  const [decision, record, committee] = await Promise.all([
    lastDecision(c),
    reviewerRecord(c.reviewer),
    c.reviewer.kind === "committee" ? committeeConfig(c.reviewer.policy, c.reviewer.tokenName) : Promise.resolve(null),
  ]);
  const content = c.content;
  const approved = approvedCount(c);

  return (
    <main>
      <header className="app-head">
        <div className="wrap p-hero">
          <div>
            <div className="p-tags" style={{ marginBottom: 14 }}>
              <PhaseTag phase={phase} c={c} />
              {c.creatorKey === teamKey() && <span className="state">Example</span>}
            </div>
            <h1 className="serif">
              <Untrusted text={titleOf(c)} />
            </h1>
            {content?.summary && (
              <p>
                <Untrusted text={content.summary} />
              </p>
            )}
            {c.creatorKey === teamKey() && (
              <p className="p-example">{net === "mainnet"
                  ? "A project launched by the Tranche team on mainnet. Pledges here are real money."
                  : `An example project launched by the Tranche team on ${net}. Back it with ${c.currency.unit === "lovelace" ? "test ADA" : c.currency.ticker} only.`}</p>
            )}
          </div>
          <div className="p-hero-cover">
            <Cover name={coverFor(c)} />
          </div>
        </div>
      </header>
      <div className="app-main">
        <div className="wrap project">
          <div>
            <TrancheBar campaign={c} />
            <div className="figures">
              <div className="fig">
                <b className="num">{money(c, c.raised)}</b>
                <span>
                  of {money(c, c.goal)} goal · {percentRaised(c)}%
                </span>
              </div>
              <div className="fig">
                <b className="num">{money(c, c.released)}</b>
                <span>released to the creator</span>
              </div>
              <div className="fig">
                <b className="num">{phase === "collecting" ? relTime(c.deadline, now).replace(/^in /, "") : dateOf(c.deadline)}</b>
                <span>{phase === "collecting" ? "left to collect" : "collection closed"}</span>
              </div>
            </div>

            {decision && (
              <div className="notice" style={{ marginBottom: 8 }}>
                <b>The reviewer’s last note</b>
                {decision.note.note && (
                  <p className="prose" style={{ margin: "0 0 6px" }}>
                    <Untrusted text={decision.note.note} />
                  </p>
                )}
                {decision.note.evidence && (
                  <p className="small mono" style={{ margin: 0 }}>
                    Evidence: <Untrusted text={decision.note.evidence} />
                  </p>
                )}
                <a className="small btn-text" href={explorerTx(net, decision.txHash)} target="_blank" rel="noopener noreferrer">
                  See the decision on chain
                </a>
              </div>
            )}

            <section className="section" aria-labelledby="plan-title">
              <h2 id="plan-title">The money plan</h2>
              <ol className="ms-list">
                {c.milestones.map((m, i) => {
                  const s = segs[i]!;
                  return (
                    <li key={i}>
                      <span className={`ms-dot ${DOT[s.state] ?? ""}`} aria-hidden="true">
                        {i + 1}
                      </span>
                      <span>
                        <b>
                          <Untrusted text={milestoneName(c, i)} />
                        </b>
                        <span className="small muted" style={{ display: "block" }}>
                          {m.bps / 100}% of what is raised · review by {dateOf(m.deadline)}
                          {WORD[s.state] ? ` · ${WORD[s.state]}` : ""}
                        </span>
                      </span>
                      <b className="num">{money(c, (BigInt(c.raised === "0" ? c.goal : c.raised) * BigInt(m.bps)) / 10_000n)}</b>
                    </li>
                  );
                })}
              </ol>
              <p className="small muted">
                {approved} of {c.milestones.length} parts approved. Each approved part is paid out evenly over {durationOf(c.streamMs)}. Tranche keeps {c.feeBps / 100}% of each payout.
              </p>
            </section>

            <section className="section" aria-labelledby="rev-title">
              <h2 id="rev-title">Who reviews</h2>
              <p style={{ margin: 0 }}>
                {content?.reviewerName ? (
                  <>
                    <b>
                      <Untrusted text={content.reviewerName} />
                    </b>
                    , as named by the creator.{" "}
                  </>
                ) : null}
                {c.reviewer.kind === "committee"
                  ? committee
                    ? `A committee of ${committee.members.length} approves each milestone: any ${committee.threshold} of them must sign together. The committee is fixed in the contract and cannot be swapped after launch.`
                    : "A committee wallet approves each milestone. The wallet is fixed in the contract, but Tranche could not confirm who its members are or that they cannot change. Ask the creator before you back this project."
                  : "One wallet approves each milestone. Its key is fixed in the contract and cannot be swapped after launch."}
              </p>
              {record && (
                <p className="small muted" style={{ margin: "10px 0 0" }}>
                  {record.projects <= 1 && record.approved + record.rejected + record.late === 0
                    ? "Track record: this is the first project this reviewer has taken on here."
                    : `Track record on Tranche: ${record.projects} ${record.projects === 1 ? "project" : "projects"}, ${record.approved} ${record.approved === 1 ? "part" : "parts"} approved, ${record.rejected} rejected, ${record.late} ${record.late === 1 ? "review" : "reviews"} missed.`}{" "}
                  Read from the chain, closed projects included. <Link className="rev-link" href="/reviewers">Compare every reviewer</Link>
                </p>
              )}
              {committee?.members.includes(c.creatorKey) && (
                <p className="notice warn" role="note" style={{ marginTop: 12 }}>
                  <b>The creator sits on the committee</b>
                  Their own signature counts toward the {committee.threshold} needed to approve a payout.
                </p>
              )}
              {selfReviewed(c) && (
                <p className="notice warn" role="note" style={{ marginTop: 12 }}>
                  <b>The creator reviews their own milestones</b>
                  Nobody else approves the payouts. Your money is still returned if the goal is missed or a review is late,
                  but a payout cannot be stopped by an independent reviewer.
                </p>
              )}
            </section>

            {content?.story && (
              <section className="section" aria-labelledby="story-title">
                <h2 id="story-title">About the project</h2>
                <p className="prose">
                  <Untrusted text={content.story} />
                </p>
              </section>
            )}
            {content?.risks && (
              <section className="section" aria-labelledby="risk-title">
                <h2 id="risk-title">What could go wrong</h2>
                <p className="prose">
                  <Untrusted text={content.risks} />
                </p>
              </section>
            )}
            {content?.link && (
              <p className="small muted">
                The creator’s link, shown as text: <Untrusted className="mono" text={content.link} />
              </p>
            )}
            {!content && (
              <p className="small muted section">The creator launched this project without a title or story, so only the on-chain terms are shown.</p>
            )}

            <details className="tech">
              <summary>Technical details</summary>
              <dl>
                <dt>Project id</dt>
                <dd className="mono">{c.id}</dd>
                <dt>Creator</dt>
                <dd className="mono">
                  <a href={explorerAddress(net, c.creatorAddress)} target="_blank" rel="noopener noreferrer">
                    {c.creatorAddress}
                  </a>
                </dd>
                <dt>Reviewer</dt>
                <dd className="mono">
                  {c.reviewer.kind === "committee"
                    ? `committee wallet ${c.reviewer.policy}${committee ? `, members ${committee.members.join(", ")}` : ""}`
                    : `${c.reviewer.kind} hash ${c.reviewer.hash}`}
                </dd>
                <dt>Contract output</dt>
                <dd className="mono">
                  <a href={explorerTx(net, c.utxo.txHash)} target="_blank" rel="noopener noreferrer">
                    {c.utxo.txHash}#{c.utxo.outputIndex}
                  </a>
                </dd>
                {c.launchTx && (
                  <>
                    <dt>Launched in</dt>
                    <dd className="mono">
                      <a href={explorerTx(net, c.launchTx)} target="_blank" rel="noopener noreferrer">
                        {c.launchTx}
                      </a>
                    </dd>
                  </>
                )}
                <dt>Held now</dt>
                <dd className="num">{money(c, c.pool)} in the pot</dd>
              </dl>
            </details>
          </div>
          <aside aria-label="What you can do">
            <ProjectActions c={c} minPledge={DEFAULT_PARAMS.minPledge.toString()} deposit={DEFAULT_PLEDGE_DEPOSIT.toString()} />
          </aside>
        </div>
      </div>
    </main>
  );
}
