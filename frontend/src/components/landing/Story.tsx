"use client";
// "Follow your 100 ADA": five chapters that reveal as they scroll into view.
// The amounts come from the same example and the same split as the demo.
import { type CSSProperties, useEffect, useRef, useState } from "react";

import { EXAMPLE } from "@/lib/example";
import { ada, milestoneName, splitPledge } from "@/lib/view";

const STEPS = ["Pledge", "Goal reached", "Review", "Payout", "If it goes wrong"];

export function Story({ feeBps }: { feeBps: number }) {
  const [step, setStep] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const chapters = [...(root.current?.querySelectorAll<HTMLElement>(".chapter") ?? [])];
    const io = new IntersectionObserver(
      (entries) => {
        for (const en of entries) {
          if (!en.isIntersecting) continue;
          en.target.classList.add("seen");
          setStep(Number((en.target as HTMLElement).dataset.step));
        }
      },
      { rootMargin: "-35% 0px -45% 0px" },
    );
    chapters.forEach((c) => io.observe(c));
    return () => io.disconnect();
  }, []);

  const c = EXAMPLE;
  const w = c.milestones.map((m) => m.bps);
  const mine = splitPledge(c, 100_000_000n);
  const firstPart = (BigInt(c.goal) * BigInt(w[0]!)) / 10_000n;
  const days = Math.round(c.streamMs / 86_400_000);
  const bar = (states: ("" | "paid" | "back")[], fills: number[]) => (
    <div className="mini-bar">
      {w.map((bps, i) => (
        <i key={i} className={states[i]} style={{ flex: bps, "--f": fills[i] } as CSSProperties}>
          {states[i] !== "back" && <b />}
        </i>
      ))}
    </div>
  );

  return (
    <section className="story wrap" id="how" aria-labelledby="how-title">
      <h2 className="serif" id="how-title">
        Follow your 100&nbsp;ADA, from pledge to&nbsp;payout.
      </h2>
      <div className="story-grid" ref={root}>
        <ol className="steps" aria-hidden="true">
          {STEPS.map((s, i) => (
            <li key={s} className={i === step ? "on" : ""}>
              {s}
            </li>
          ))}
        </ol>
        <div>
          <article className="chapter" data-step="0">
            <div className="stage" aria-hidden="true">
              <div className="glow" />
              <div className="orbit" />
              <div className="glass g1">
                <div className="g-head">
                  <span className="mk">1</span>Your pledge
                </div>
                <div className="g-row">
                  100 ADA sent from your wallet<span className="ck">✓</span>
                </div>
                <div className="g-row">
                  Waiting for the next round<span className="ck">✓</span>
                </div>
                <div className="g-row">
                  Added to the project’s pot<span className="ck">✓</span>
                </div>
              </div>
              <div className="glass g2">
                <div className="g-head">
                  <span className="mk">%</span>Example project · collecting
                </div>
                {bar(["", "", ""], [1, 1, 0.05])}
              </div>
            </div>
            <h3>Pledge in a minute.</h3>
            <p>Your ADA waits in line briefly, then joins the pot. Until it is added, you can cancel and take it all back.</p>
          </article>

          <article className="chapter" data-step="1">
            <div className="stage" aria-hidden="true">
              <div className="glow" />
              <div className="orbit" />
              <div className="glass g1">
                <div className="g-head">
                  <span className="mk">✓</span>Goal reached · {ada(c.goal)}
                </div>
                {bar(["", "", ""], [1, 1, 1])}
                <div className="g-row">
                  Locked in the contract<span className="ck">✓</span>
                </div>
                <div className="g-row">
                  Split into {c.milestones.length} milestone parts<span className="ck">✓</span>
                </div>
              </div>
              <div className="glass g2">
                <div className="g-head">
                  <span className="mk">?</span>Who can take it out?
                </div>
                <div className="g-row">
                  Not the creator, not Tranche<span className="ck">✓</span>
                </div>
                <div className="g-row">
                  Only the rules in the contract<span className="ck">✓</span>
                </div>
              </div>
            </div>
            <h3>The pot locks. Nobody can grab it.</h3>
            <p>Once the goal is met, the money can only move the way the rules allow: to the creator after an approval, or back to the backers.</p>
          </article>

          <article className="chapter" data-step="2">
            <div className="stage" aria-hidden="true">
              <div className="glow" />
              <div className="orbit" />
              <div className="glass g1">
                <div className="g-head">
                  <span className="mk">1</span>Part 1: {milestoneName(c, 0)}
                </div>
                <div className="g-row">
                  <span>
                    <span className="lab">Evidence</span>Receipts and delivery photos
                  </span>
                  <span className="ck">✓</span>
                </div>
                <div className="g-row">
                  <span>
                    <span className="lab">Reviewer</span>
                    {c.content!.reviewerName}
                  </span>
                  <span className="ck">✓</span>
                </div>
              </div>
              <div className="glass g2">
                <div className="g-head">
                  <span className="mk">✓</span>Reviewer decision
                </div>
                <span className="stamp">APPROVED</span>
                <div className="g-row">
                  Recorded on Cardano with a note<span className="ck">✓</span>
                </div>
              </div>
            </div>
            <h3>Someone independent checks the work.</h3>
            <p>Each milestone is reviewed by a person or a panel named before you pledge. Every decision is public, on chain.</p>
          </article>

          <article className="chapter" data-step="3">
            <div className="stage" aria-hidden="true">
              <div className="glow" />
              <div className="orbit" />
              <div className="glass g1">
                <div className="g-head">
                  <span className="mk">→</span>Paying out part 1
                </div>
                {bar(["paid", "", ""], [1, 1, 1])}
                <div className="g-row">
                  {ada(firstPart)}, evenly over {days} days<span className="ck">✓</span>
                </div>
                <div className="g-row">
                  {feeBps / 100}% to Tranche, only on what is paid<span className="ck">✓</span>
                </div>
              </div>
              <div className="glass g2">
                <div className="g-head">
                  <span className="mk">2</span>Parts 2 and 3
                </div>
                <div className="g-row">
                  Still locked, waiting for their review<span className="ck">✓</span>
                </div>
              </div>
            </div>
            <h3>Paid out gradually, part by part.</h3>
            <p>An approved part streams to the creator over time. The rest stays locked until its own milestone is reviewed.</p>
          </article>

          <article className="chapter" data-step="4">
            <div className="stage" aria-hidden="true">
              <div className="glow" />
              <div className="orbit" />
              <div className="glass g1">
                <div className="g-head">
                  <span className="mk">!</span>Part 3: not delivered
                </div>
                <span className="stamp no">NOT APPROVED</span>
                {bar(["paid", "paid", "back"], [1, 1, 0])}
              </div>
              <div className="glass g2">
                <div className="g-head">
                  <span className="mk">↩</span>Your share
                </div>
                <div className="g-row">
                  {ada(mine.at(-1)!)} not paid out<span className="ck">✓</span>
                </div>
                <span className="pill">Take it back</span>
              </div>
            </div>
            <h3>If it goes wrong, the rest comes back.</h3>
            <p>A milestone that is rejected, or not reviewed in time, ends the payouts. Every backer takes back their share of what was not paid.</p>
          </article>
        </div>
      </div>
    </section>
  );
}
