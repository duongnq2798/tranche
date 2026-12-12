import Image from "next/image";
import Link from "next/link";
import { DEFAULT_PARAMS, DEFAULT_PLEDGE_DEPOSIT } from "tranche-off-chain";

import { Landscape } from "@/components/bits";
import { Demo } from "@/components/landing/Demo";
import { KindsReel } from "@/components/landing/KindsReel";
import { PhotoProof } from "@/components/landing/PhotoProof";
import { Story } from "@/components/landing/Story";
import { EXAMPLE } from "@/lib/example";
import { ada, milestoneName, splitPledge } from "@/lib/view";
import { publicConfig } from "@/server/public-config";

const KINDS = [
  "Open-source tools",
  "Community solar",
  "Indie games",
  "Research grants",
  "School supplies",
  "Documentaries",
  "Hardware prototypes",
  "Local events",
  "Translations",
  "Music albums",
  "Clean water",
  "Developer tooling",
];

export default function Home() {
  const config = publicConfig();
  const fee = DEFAULT_PARAMS.feeBps;
  const min = DEFAULT_PARAMS.minPledge;
  const band = splitPledge(EXAMPLE, 250_000_000n);
  return (
    <main>
      <section className="hero">
        <Landscape id="hero" />
        <div className="hero-copy wrap">
          <div className="badges">
            <span className="badge">
              <i />
              Built on Cardano
            </span>
            <span className="badge">Open source</span>
          </div>
          <h1 className="serif">Back the work, not&nbsp;the&nbsp;promise.</h1>
          <p className="hero-sub">
            Your pledge is paid out one milestone at a time, only after an independent reviewer checks the work. If a milestone fails, you take
            back what was not paid.
          </p>
          <div className="ctas">
            <Link className="btn btn-cream" href="/explore">
              Explore projects
            </Link>
            <Link className="btn btn-line" href="/start">
              Start a project
            </Link>
          </div>
          <div className="reassure">
            Back from {ada(min)}. Tranche keeps {fee / 100}% of each payout, and nothing if a project fails.
          </div>
        </div>

        <Demo minPledge={min.toString()} deposit={DEFAULT_PLEDGE_DEPOSIT.toString()} feeBps={fee} />

        <div className="facts wrap">
          <p>What keeps it honest</p>
          <ul>
            <li>The rules run in a Cardano smart contract</li>
            <li>Built on IOG’s contracts-library</li>
            <li>
              <a href={config.repo} target="_blank" rel="noopener noreferrer">
                Code open on GitHub
              </a>
            </li>
            <li>
              <Link href="/protection">What it protects, and where it stops</Link>
            </li>
          </ul>
        </div>
      </section>

      <Story feeBps={fee} />

      <PhotoProof />

      <section className="band" aria-labelledby="band-title">
        <div className="wrap band-grid">
          <div>
            <div className="eyebrow">For backers</div>
            <div className="ruled">
              <h2 className="serif" id="band-title">
                Every ADA has a&nbsp;plan.
              </h2>
            </div>
            <p className="lede">See exactly when each part of your pledge can be paid, and to whom, before you sign anything.</p>
          </div>
          <div className="card-w">
            <div className="kicker">Example: you back 250 ADA</div>
            <ul className="rows">
              {band.map((p, i) => (
                <li key={i}>
                  <span>
                    Part {i + 1} · {milestoneName(EXAMPLE, i)}
                  </span>
                  <b className="num">{ada(p)}</b>
                </li>
              ))}
              <li>
                <span>Reviewed by</span>
                <b>{EXAMPLE.content!.reviewerName}</b>
              </li>
            </ul>
          </div>
        </div>
      </section>

      <section className="who-sec" id="for" aria-labelledby="for-title">
        <div className="wrap">
          <h2 className="serif" id="for-title">
            Built for everyone in the deal.
          </h2>
          <p className="lead">Backers, creators and reviewers each get a screen made for their part.</p>
          <div className="who-grid">
            <div className="who-card">
              <div className="who-photo">
                <Image src="/img/backer.webp" alt="A woman at a table with a mug, checking her phone" fill sizes="(max-width: 900px) 100vw, 360px" style={{ objectFit: "cover", objectPosition: "50% 35%" }} />
              </div>
              <h3>Backers</h3>
              <p>See your pledges, what was paid, and what you can take back.</p>
              <div className="mac" aria-hidden="true">
                <div className="mac-top">
                  <i />
                  <i />
                  <i />
                  &nbsp;My pledges
                </div>
                <div className="mac-body">
                  <div className="mac-row">
                    <span>Solar kits</span>
                    <b>Paying out</b>
                  </div>
                  <div className="mac-row">
                    <span>Plutus debugger</span>
                    <b>Collecting</b>
                  </div>
                  <div className="mac-row">
                    <span>Field recordings</span>
                    <b style={{ color: "var(--back)" }}>40 ADA to take back</b>
                  </div>
                </div>
              </div>
            </div>
            <div className="who-card">
              <div className="who-photo">
                <Image src="/img/creator.webp" alt="A woodworker drilling a board at his workbench" fill sizes="(max-width: 900px) 100vw, 360px" style={{ objectFit: "cover", objectPosition: "50% 40%" }} />
              </div>
              <h3>Creators</h3>
              <p>Raise with a clear plan. Get paid as you deliver.</p>
              <div className="mac" aria-hidden="true">
                <div className="mac-top">
                  <i />
                  <i />
                  <i />
                  &nbsp;New project
                </div>
                <div className="mac-body">
                  <div className="mac-row">
                    <span>Goal</span>
                    <b>{ada(EXAMPLE.goal)}</b>
                  </div>
                  <div className="mac-row">
                    <span>Milestones</span>
                    <b>{EXAMPLE.milestones.map((m) => m.bps / 100).join(" · ")} %</b>
                  </div>
                  <div className="mac-row">
                    <span>Reviewer</span>
                    <b>{EXAMPLE.content!.reviewerName}</b>
                  </div>
                </div>
              </div>
            </div>
            <div className="who-card">
              <div className="who-photo">
                <Image src="/img/reviewer.webp" alt="A woman at a desk reading a printed document" fill sizes="(max-width: 900px) 100vw, 360px" style={{ objectFit: "cover", objectPosition: "40% 35%" }} />
              </div>
              <h3>Reviewers</h3>
              <p>Check the evidence. Approve or reject. Every decision is on the record.</p>
              <div className="mac" aria-hidden="true">
                <div className="mac-top">
                  <i />
                  <i />
                  <i />
                  &nbsp;To review
                </div>
                <div className="mac-body">
                  <div className="mac-row">
                    <span>Part 2 · {milestoneName(EXAMPLE, 1)}</span>
                    <b>4 days left</b>
                  </div>
                  <div className="mac-row">
                    <span>If you approve</span>
                    <b>Part 2 is paid out</b>
                  </div>
                  <div className="mac-row">
                    <span>If you reject</span>
                    <b>Backers take the rest back</b>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="kinds" aria-labelledby="kinds-title">
        <div className="wrap kinds-grid">
          <div>
            <h2 className="serif" id="kinds-title">
              What people fund with milestones
            </h2>
            <p className="kinds-lede">Any work that can be split into steps someone can check.</p>
            <ul className="chips">
              {KINDS.map((k) => (
                <li key={k}>{k}</li>
              ))}
            </ul>
          </div>
          <KindsReel />
        </div>
      </section>

      <section className="closing" aria-labelledby="closing-title">
        <Landscape id="closing" lift={160} />
        <div className="closing-copy wrap">
          <h2 className="serif" id="closing-title">
            Start with one milestone.
          </h2>
          <p>Back a project you believe in, or raise for your own with a plan people can trust.</p>
          <div className="ctas">
            <Link className="btn btn-cream" href="/explore">
              Explore projects
            </Link>
            <Link className="btn btn-line" href="/start">
              Start a project
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
