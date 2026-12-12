import type { Metadata } from "next";
import Link from "next/link";

import { ChainProblem } from "@/components/ChainProblem";
import { Landscape, Untrusted } from "@/components/bits";
import { reviewerKeyOfView, reviewerKindOf } from "@/lib/reviewers";
import type { CampaignView } from "@/lib/view";
import { readCampaigns } from "@/server/campaigns";
import { reviewerBoard } from "@/server/history";
import { network } from "@/server/provider";

export const metadata: Metadata = {
  title: "Reviewers",
  description: "Every reviewer named on a Tranche project, with what they approved, rejected and missed, read from Cardano.",
};
export const revalidate = 60;

const KIND_LABEL = { key: "One wallet", script: "Script", committee: "Committee" } as const;
const KEY_LABEL = { key: "Wallet key", script: "Script hash", committee: "Committee wallet" } as const;

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export default async function Reviewers() {
  const [result, board] = await Promise.all([readCampaigns(), reviewerBoard()]);
  const net = network();
  const live = new Map<string, CampaignView>(result.ok ? result.campaigns.map((c) => [c.id, c]) : []);
  // Names are written by each creator at launch, so one reviewer can carry several.
  const names = new Map<string, string[]>();
  for (const c of live.values()) {
    const name = c.content?.reviewerName?.trim();
    if (!name) continue;
    const key = reviewerKeyOfView(c.reviewer);
    const list = names.get(key) ?? [];
    if (!list.includes(name)) list.push(name);
    names.set(key, list);
  }

  return (
    <main>
      <header className="app-head">
        <Landscape id="rv" lift={420} />
        <div className="wrap" style={{ position: "relative" }}>
          <h1 className="serif">Reviewers and their records</h1>
          <p>
            Every reviewer named on a Tranche project, with each milestone they approved, rejected or let run late. Read from
            Cardano {net}, closed projects included. A reviewer cannot hide a missed review.
          </p>
        </div>
      </header>
      <div className="app-main">
        <div className="wrap">
          {!result.ok ? (
            <ChainProblem result={result} network={net} />
          ) : board === null ? (
            <div className="notice err" role="alert">
              <b>The records could not be read just now</b>
              Cardano did not answer in time. Reload the page in a minute.
            </div>
          ) : board.length === 0 ? (
            <div className="empty">
              <h2>No reviewers yet</h2>
              <p>A reviewer appears here once a project names them.</p>
              <p>
                <Link className="btn btn-ink" href="/start">
                  Start a project
                </Link>
              </p>
            </div>
          ) : (
            <>
              <p className="small muted" style={{ margin: "0 0 22px", maxWidth: "68ch" }}>
                Names are what each creator wrote at launch. The key under each name is what the contract checks: only that wallet
                or committee can approve a payout.
              </p>
              <ol className="rev-list">
                {board.map((t) => {
                  const kind = reviewerKindOf(t.key);
                  const id = t.key.slice(t.key.indexOf(":") + 1);
                  const known = names.get(t.key) ?? [];
                  const projects = t.campaignIds.map((cid) => live.get(cid)).filter((c): c is CampaignView => Boolean(c));
                  const closed = t.campaignIds.length - projects.length;
                  const r = t.record;
                  return (
                    <li key={t.key} className="card-w rev">
                      <div className="rev-head">
                        <span className="state">{KIND_LABEL[kind]}</span>
                        <h2 className="serif">
                          {known[0] ? <Untrusted text={known[0]} /> : <span className="muted">No name given</span>}
                        </h2>
                      </div>
                      {known.length > 1 && (
                        <p className="small muted" style={{ margin: "4px 0 0" }}>
                          Also named{" "}
                          {known.slice(1).map((n, i) => (
                            <span key={n}>
                              {i > 0 ? ", " : ""}“<Untrusted text={n} />”
                            </span>
                          ))}{" "}
                          by other creators.
                        </p>
                      )}
                      <dl className="rev-stats">
                        <div>
                          <dt>Projects</dt>
                          <dd>{r.projects}</dd>
                        </div>
                        <div>
                          <dt>Parts approved</dt>
                          <dd className={r.approved > 0 ? "paid" : undefined}>{r.approved}</dd>
                        </div>
                        <div>
                          <dt>Rejected</dt>
                          <dd>{r.rejected}</dd>
                        </div>
                        <div>
                          <dt>Reviews missed</dt>
                          <dd className={r.late > 0 ? "back" : undefined}>{r.late}</dd>
                        </div>
                      </dl>
                      {r.selfReviewed > 0 && (
                        <p className="notice warn" role="note" style={{ marginTop: 14 }}>
                          <b>Reviews their own {r.selfReviewed === 1 ? "project" : "projects"}</b>
                          In {plural(r.selfReviewed, "project", "projects")} the reviewer is the creator&apos;s own wallet, so nobody
                          independent approves those payouts.
                        </p>
                      )}
                      {(projects.length > 0 || closed > 0) && (
                        <p className="small" style={{ margin: "14px 0 0" }}>
                          {projects.map((c, i) => (
                            <span key={c.id}>
                              {i > 0 ? " · " : ""}
                              <Link href={`/p/${c.id}`}>{c.content?.title ? <Untrusted text={c.content.title} /> : "Untitled project"}</Link>
                            </span>
                          ))}
                          {closed > 0 && (
                            <span className="muted">
                              {projects.length > 0 ? " · " : ""}
                              {plural(closed, "closed project", "closed projects")}
                            </span>
                          )}
                        </p>
                      )}
                      <p className="rev-key small muted">
                        {KEY_LABEL[kind]} <span className="mono">{id}</span>
                      </p>
                    </li>
                  );
                })}
              </ol>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
