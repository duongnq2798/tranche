import type { Metadata } from "next";
import Link from "next/link";

import { CampaignCard } from "@/components/CampaignCard";
import { ChainProblem } from "@/components/ChainProblem";
import { Landscape } from "@/components/bits";
import { phaseOf } from "@/lib/view";
import { readCampaigns, teamKey } from "@/server/campaigns";
import { network } from "@/server/provider";

export const metadata: Metadata = { title: "Explore projects" };
export const revalidate = 20;

export default async function Explore() {
  const result = await readCampaigns();
  const now = Date.now();
  const net = network();
  const team = teamKey();
  const open = result.ok ? result.campaigns.filter((c) => phaseOf(c, now) === "collecting") : [];
  const rest = result.ok ? result.campaigns.filter((c) => phaseOf(c, now) !== "collecting") : [];
  return (
    <main>
      <header className="app-head">
        <Landscape id="ex" lift={420} />
        <div className="wrap" style={{ position: "relative" }}>
          <h1 className="serif">Projects you can back</h1>
          <p>
            Every project here lives on Cardano {net}. Its money plan, its reviewer and every payout are read straight from the chain.
          </p>
        </div>
      </header>
      <div className="app-main">
        <div className="wrap">
          {!result.ok ? (
            <ChainProblem result={result} network={net} />
          ) : result.campaigns.length === 0 ? (
            <div className="empty">
              <h2>No projects yet</h2>
              <p>Be the first: set a goal, split it into milestones and name a reviewer.</p>
              <p>
                <Link className="btn btn-ink" href="/start">
                  Start a project
                </Link>
              </p>
            </div>
          ) : (
            <>
              <section aria-labelledby="open-title">
                <h2 className="serif" id="open-title" style={{ fontSize: 30, margin: "0 0 18px" }}>
                  Collecting now
                </h2>
                {open.length === 0 ? (
                  <p className="muted">No project is collecting right now.</p>
                ) : (
                  <div className="grid-cards">
                    {open.map((c) => (
                      <CampaignCard key={c.id} c={c} now={now} example={c.creatorKey === team} />
                    ))}
                  </div>
                )}
              </section>
              {rest.length > 0 && (
                <section aria-labelledby="rest-title" style={{ marginTop: 56 }}>
                  <h2 className="serif" id="rest-title" style={{ fontSize: 30, margin: "0 0 18px" }}>
                    Funded, paying out or finished
                  </h2>
                  <div className="grid-cards">
                    {rest.map((c) => (
                      <CampaignCard key={c.id} c={c} now={now} example={c.creatorKey === team} />
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}
