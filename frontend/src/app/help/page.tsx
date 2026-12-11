import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { publicConfig } from "@/server/public-config";

export const metadata: Metadata = { title: "Help" };

const FAUCET = "https://docs.cardano.org/cardano-testnets/tools/faucet";

function Q({ q, children }: { q: string; children: ReactNode }) {
  return (
    <details className="faq">
      <summary>{q}</summary>
      <div className="faq-a">{children}</div>
    </details>
  );
}

export default function Help() {
  const config = publicConfig();
  const net = config.network;
  const test = net !== "mainnet";
  return (
    <main>
      <header className="app-head">
        <div className="wrap">
          <h1 className="serif">Help</h1>
          <p>How to get started, and answers to the questions people ask most.</p>
        </div>
      </header>
      <div className="app-main">
        <div className="narrow">
          <section className="section" style={{ marginTop: 0 }} aria-labelledby="start-title">
            <h2 id="start-title">Get started{test ? " in five minutes" : ""}</h2>
            <ol className="howto">
              <li>
                <b>Install a Cardano wallet</b> in your browser, such as{" "}
                <a href="https://www.lace.io" rel="noopener noreferrer" target="_blank">
                  Lace
                </a>{" "}
                or{" "}
                <a href="https://eternl.io" rel="noopener noreferrer" target="_blank">
                  Eternl
                </a>
                , and create a wallet. Write the recovery words down somewhere safe.
              </li>
              {test && (
                <>
                  <li>
                    <b>Switch the wallet to {net}</b>, Cardano&rsquo;s test network. In Lace it is under Settings, then Network.
                  </li>
                  <li>
                    <b>Get free test ADA</b> from the{" "}
                    <a href={FAUCET} rel="noopener noreferrer" target="_blank">
                      Cardano faucet
                    </a>
                    . Choose {net === "preprod" ? "Preprod" : "Preview"}, paste your wallet&rsquo;s receiving address, and wait a minute. Test ADA has no value.
                  </li>
                </>
              )}
              <li>
                <b>Press &ldquo;Connect wallet&rdquo;</b> at the top of this site and pick your wallet.
              </li>
              <li>
                <b>Open a project and back it.</b> Your wallet shows exactly what the transaction does before you sign.
              </li>
            </ol>
            <p className="small muted" style={{ marginTop: 16 }}>
              <Link href="/explore">See the projects</Link> · <Link href="/start">Start your own</Link>
            </p>
          </section>

          <section className="section" aria-labelledby="back-title">
            <h2 id="back-title">Backing a project</h2>
            <Q q="What happens right after I pledge?">
              <p>
                Your pledge waits in line for a few minutes, then joins the project&rsquo;s pot in the next round. Until it has joined, you can cancel it
                from the project page (&ldquo;Take this pledge back&rdquo;) and get all of it back. Anyone can also press &ldquo;Add waiting pledges now&rdquo; to add
                them straight away.
              </p>
              <p>
                Each pledge also carries a 2 ADA deposit. It comes back to you when your pledge joins the pot, together with your receipt tokens.
              </p>
            </Q>
            <Q q="What are the receipt tokens in my wallet?">
              <p>
                They prove your share of the project: one token for each lovelace you pledged. Keep them in your wallet. If the project stops, you hand
                them back to take back your share of the money that was not paid. Whoever holds them can claim that share, so do not send them away.
              </p>
            </Q>
            <Q q="When can I get my money back?">
              <p>In three cases, and there is no deadline to claim:</p>
              <ul>
                <li>the project did not reach its goal by the closing date;</li>
                <li>the reviewer rejected a milestone;</li>
                <li>the reviewer did not decide before a milestone&rsquo;s review date. After that date anyone can end the payouts.</li>
              </ul>
              <p>Open the project, connect the wallet you backed with, and press &ldquo;Take back&rdquo;. The button shows the amount you will receive.</p>
            </Q>
            <Q q="How much do I get back?">
              <p>
                Your share of what was not paid out. If you put in 10% of a project&rsquo;s money and 40% of it was already paid to the creator, you
                get back 10% of the remaining 60%. Money already paid for approved milestones stays with the creator.
              </p>
            </Q>
            <Q q="Can the creator or the people who run this site take the money?">
              <p>
                No. The money sits in a Cardano smart contract, not with the creator and not with us. It can only go to the creator after a
                milestone is approved, or back to the backers. <Link href="/protection">How your money is protected</Link> explains what the
                contract guarantees and where that stops.
              </p>
            </Q>
            <Q q="What does it cost?">
              <p>
                Cardano charges a small network fee for each transaction: about 0.2 ADA to pledge, and about 0.6 ADA for steps that run the contract,
                such as taking back your share. Tranche keeps 1% of each payout to a creator, and nothing when a project fails.
              </p>
            </Q>
          </section>

          <section className="section" aria-labelledby="create-title">
            <h2 id="create-title">Starting a project</h2>
            <Q q="What do I need to decide?">
              <p>
                A goal in ADA, a closing date, and the milestones: what each one delivers, its share of the money, and the date it must be reviewed
                by. Each milestone must be worth at least 10 ADA. You also name a reviewer by their wallet address, and choose over how many days
                each approved part is paid to you.
              </p>
              <p>None of this can be changed after launch. That is what lets backers trust it.</p>
            </Q>
            <Q q="Who should my reviewer be?">
              <p>
                Someone your backers trust to check the work honestly and on time: a partner organisation, a grant programme, a well-known person in
                your community, or a group that signs together from a shared wallet. You can name yourself, but the project page will then tell
                backers that nobody else checks your milestones.
              </p>
            </Q>
            <Q q="When do I get paid?">
              <p>
                After the closing date, anyone can press &ldquo;Settle the collection&rdquo; on the project page; if the goal was reached, the payouts can begin. Then, each time your reviewer approves a
                milestone, that part starts flowing to you evenly over the days you chose. Collect what has arrived from My pledges whenever you like.
              </p>
            </Q>
            <Q q="What does launching cost?">
              <p>
                You lock a 5 ADA reserve with the project, returned when you close it at the end, plus the network fee of about 0.7 ADA. Tranche
                charges nothing to launch.
              </p>
            </Q>
          </section>

          <section className="section" aria-labelledby="review-title">
            <h2 id="review-title">Reviewing</h2>
            <Q q="What does a reviewer do?">
              <p>
                For each milestone, check the evidence the creator shares and decide before its review date: approve, which pays that part to the
                creator, or reject, which ends the payouts so backers take back the rest. Each decision can carry a short public note.
              </p>
            </Q>
            <Q q="Can several people review together?">
              <p>
                Yes. When you start a project, choose <b>A committee</b>, paste each member&rsquo;s wallet address, and choose how many of them must
                sign. An approval then needs that many members to sign the same transaction, so no single member can release money. The members are
                fixed at launch. On the project page, backers see how many members there are and how many must sign.
              </p>
              <p>
                Today a committee signs its decisions with the command-line tool, which collects each member&rsquo;s signature; the website shows the
                result. Signing in the browser is planned.
              </p>
            </Q>
            <Q q="Where do I see a reviewer&rsquo;s past decisions?">
              <p>
                On every project page, under &ldquo;Who reviews&rdquo;: how many projects the reviewer took on, how many parts they approved and
                rejected, and how many reviews they let pass their date. It is read from the chain and includes projects that have since closed.
              </p>
            </Q>
            <Q q="What if I cannot decide in time?">
              <p>
                After a milestone&rsquo;s review date, anyone can end the payouts, and backers take back what was not paid. A late reviewer can never
                lock the money in.
              </p>
            </Q>
          </section>

          <section className="section" aria-labelledby="wallet-title">
            <h2 id="wallet-title">Wallets</h2>
            <Q q="The site says my wallet is on the wrong network.">
              <p>
                This site runs on Cardano {net}. Switch your wallet to {net} in its settings, then reload the page.
              </p>
            </Q>
            <Q q="My wallet mentions collateral.">
              <p>
                Some wallets set aside a few ADA as collateral before you use a smart contract for the first time. It stays yours. It would only be
                taken if a transaction failed inside the contract, and this site checks every transaction before you sign it. If your wallet asks to
                set collateral, accept.
              </p>
            </Q>
            <Q q="A transaction failed or is taking long.">
              <p>
                Nothing is taken unless the transaction lands on chain. Reload the page after a minute: the site only says a step is done once
                Cardano has recorded it. If it keeps failing, the message on the page says what to change.
              </p>
            </Q>
          </section>
        </div>
      </div>
    </main>
  );
}
