import type { Metadata } from "next";

import { explorerAddress } from "@/lib/config";
import { publicConfig } from "@/server/public-config";

export const metadata: Metadata = { title: "How your money is protected" };

export default function Protection() {
  const config = publicConfig();
  return (
    <main>
      <header className="app-head">
        <div className="wrap">
          <h1 className="serif">How your money is protected, and where that stops.</h1>
          <p>Tranche is a set of rules running in a Cardano smart contract. Here is what those rules promise, and what they cannot.</p>
        </div>
      </header>
      <div className="app-main">
        <div className="narrow">
          <section className="section" style={{ marginTop: 0 }}>
            <h2>What the contract guarantees</h2>
            <ul className="rows">
              <li>
                <span>Money in a project can only go to the creator after its milestone is approved, or back to the backers.</span>
              </li>
              <li>
                <span>Nobody, including the creator and the people who run this site, can take it out any other way.</span>
              </li>
              <li>
                <span>The reviewer, the milestones, their shares and their dates are fixed at launch and cannot be changed afterwards.</span>
              </li>
              <li>
                <span>If the goal is missed, a milestone is rejected, or a review is late, every backer can take back their share of what was not paid. There is no deadline to do it.</span>
              </li>
              <li>
                <span>The fee is fixed at launch for each project and is taken only from approved payouts.</span>
              </li>
            </ul>
          </section>

          <section className="section">
            <h2>What it cannot promise</h2>
            <ul className="rows">
              <li>
                <span>
                  <b>It does not check the work.</b> The reviewer does. Back projects whose reviewer you trust, and read their notes on past decisions.
                </span>
              </li>
              <li>
                <span>
                  <b>Approved money is gone.</b> Once a milestone is approved, its part streams to the creator and cannot be called back.
                </span>
              </li>
              <li>
                <span>
                  <b>A dishonest reviewer can approve bad work.</b> The contract limits the damage to one milestone at a time, but cannot stop it. A
                  committee spreads that trust: an approval then needs several members to sign, but if enough of them agree, they can still approve
                  bad work.
                </span>
              </li>
              <li>
                <span>
                  <b>Project texts are written by creators.</b> Titles, stories and links are shown as they were written, and are not checked by anyone.
                </span>
              </li>
              <li>
                <span>
                  <b>The operator can pause new activity.</b> A pause stops new launches and new pledges joining the pot. It never stops approvals, refunds or payouts.
                </span>
              </li>
              <li>
                <span>
                  <b>It is new software.</b> The contracts have automated tests but have not had an independent security audit yet. {config.network === "mainnet" ? "This copy runs on Cardano mainnet with real money, so back with amounts you could afford to lose." : `It runs on Cardano ${config.network}, with test money only.`}
                </span>
              </li>
            </ul>
          </section>

          <section className="section">
            <h2>Check it yourself</h2>
            {config.trancheAddress ? (
              <dl className="tech" style={{ display: "grid", gridTemplateColumns: "160px 1fr", gap: "8px 12px", fontSize: 14 }}>
                <dt>Contract address</dt>
                <dd className="mono" style={{ margin: 0, overflowWrap: "anywhere" }}>
                  <a href={explorerAddress(config.network, config.trancheAddress)} target="_blank" rel="noopener noreferrer">
                    {config.trancheAddress}
                  </a>
                </dd>
                <dt>Token policy</dt>
                <dd className="mono" style={{ margin: 0, overflowWrap: "anywhere" }}>
                  {config.policyId}
                </dd>
                <dt>Settings address</dt>
                <dd className="mono" style={{ margin: 0, overflowWrap: "anywhere" }}>
                  {config.settings!.address}
                </dd>
              </dl>
            ) : (
              <p className="muted">The contracts are not deployed on {config.network} yet. Their addresses will be listed here once they are.</p>
            )}
            <p>
              The full source, the specification and the test suite are on{" "}
              <a className="btn-text" href={config.repo} target="_blank" rel="noopener noreferrer">
                GitHub
              </a>
              .
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}
