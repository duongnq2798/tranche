"use client";
// The landing page's example window: four tabs, one per role. Nothing here
// touches the chain; the hold button rehearses the gesture and says so.
import Link from "next/link";
import { type CSSProperties, useEffect, useRef, useState } from "react";

import { HoldButton } from "@/components/HoldButton";
import { TrancheBar } from "@/components/bits";
import { EXAMPLE, EXAMPLE_CREATOR } from "@/lib/example";
import { ada, dateOf, milestoneName, parseAda, splitPledge } from "@/lib/view";

const TABS = [
  { id: "back", label: "Back" },
  { id: "review", label: "Review" },
  { id: "paid", label: "Get paid" },
  { id: "refund", label: "Refund" },
] as const;
type Tab = (typeof TABS)[number]["id"];

export function Demo({ minPledge, deposit, feeBps }: { minPledge: string; deposit: string; feeBps: number }) {
  const [tab, setTab] = useState<Tab>("back");
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const select = (i: number) => {
    setTab(TABS[i]!.id);
    refs.current[i]?.focus();
  };
  return (
    <div className="demo" id="example">
      <div className="tabs" role="tablist" aria-label="What Tranche does, by role">
        {TABS.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            className="tab"
            role="tab"
            id={`tb-${t.id}`}
            aria-controls={`t-${t.id}`}
            aria-selected={tab === t.id}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") select((i + 1) % TABS.length);
              if (e.key === "ArrowLeft") select((i + TABS.length - 1) % TABS.length);
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="window">
        <div className="win-bar">
          <span className="example-tag">Example</span>
          <span className="crumb">{EXAMPLE.content!.title}</span>
          <span className="end">Nothing here is sent to Cardano</span>
        </div>
        <BackPanel on={tab === "back"} minPledge={BigInt(minPledge)} deposit={BigInt(deposit)} />
        <ReviewPanel on={tab === "review"} />
        <PaidPanel on={tab === "paid"} feeBps={feeBps} />
        <RefundPanel on={tab === "refund"} />
      </div>
    </div>
  );
}

function Panel({ id, on, children }: { id: Tab; on: boolean; children: React.ReactNode }) {
  return (
    <div className={`panel${on ? " on" : ""}`} id={`t-${id}`} role="tabpanel" aria-labelledby={`tb-${id}`} hidden={!on}>
      {children}
    </div>
  );
}

function BackPanel({ on, minPledge, deposit }: { on: boolean; minPledge: bigint; deposit: bigint }) {
  const [text, setText] = useState("100");
  const [status, setStatus] = useState("");
  const amount = parseAda(text) ?? 0n;
  const ok = amount >= minPledge;
  const parts = splitPledge(EXAMPLE, amount);
  const c = EXAMPLE;
  return (
    <Panel id="back" on={on}>
      <div>
        <div className="kicker">Collecting · closes {dateOf(c.deadline)}</div>
        <h2 className="p-title">{c.content!.title}</h2>
        <div className="by">
          by {EXAMPLE_CREATOR} · reviewed by {c.content!.reviewerName}
        </div>
        <TrancheBar campaign={c} />
        <div className="figures">
          <div className="fig">
            <b className="num">{ada(c.raised)}</b>
            <span>of {ada(c.goal)} goal</span>
          </div>
          <div className="fig">
            <b className="num">{c.milestones.length}</b>
            <span>milestones, each reviewed</span>
          </div>
        </div>
      </div>
      <div className="card-w">
        <label className="field" htmlFor="demo-amt">
          <span>You back</span>
        </label>
        <div className="amount">
          <input
            id="demo-amt"
            inputMode="decimal"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setStatus("");
            }}
            aria-describedby="demo-split"
          />
          <span>ADA</span>
        </div>
        <ul className="rows" id="demo-split">
          {parts.map((p, i) => (
            <li key={i}>
              <span>Paid when “{milestoneName(c, i)}” is approved</span>
              <b className="num">{ada(p)}</b>
            </li>
          ))}
          <li>
            <span>Deposit, returned to you</span>
            <b className="num">{ada(deposit)}</b>
          </li>
        </ul>
        <HoldButton
          label={ok ? `Hold to back ${ada(amount)}` : `The smallest pledge is ${ada(minPledge)}`}
          disabled={!ok}
          onConfirm={() => setStatus("That was a rehearsal: nothing was sent. Live projects are on the Explore page.")}
          onHint={setStatus}
        />
        <div className="status" role="status" aria-live="polite">
          {status}{" "}
          {status.startsWith("That was") && (
            <Link className="btn-text" href="/explore">
              Explore projects
            </Link>
          )}
        </div>
        <div className="fineprint">
          Goal not reached by {dateOf(c.deadline)}? Everyone takes their pledge back. A milestone fails later? You take back your share of what
          was not paid.
        </div>
      </div>
    </Panel>
  );
}

function ReviewPanel({ on }: { on: boolean }) {
  const c = EXAMPLE;
  const raised = BigInt(c.goal);
  const second = (raised * 3000n) / 10_000n;
  return (
    <Panel id="review" on={on}>
      <div>
        <div className="kicker">Waiting for your review</div>
        <h2 className="p-title">Part 2: {milestoneName(c, 1)}</h2>
        <div className="by">{EXAMPLE_CREATOR} says this milestone is done.</div>
        <div className="notice">
          <b>Evidence from the creator</b>
          Photos and sign-off sheets from each school.
        </div>
        <p className="small muted">
          Decide by {dateOf(c.milestones[1]!.deadline)}. After that, anyone can end the payouts and backers take back what was not paid.
        </p>
      </div>
      <div className="card-w">
        <div className="kicker">If you approve</div>
        <p style={{ margin: "0 0 14px" }}>{ada(second)} goes to {EXAMPLE_CREATOR}, paid out evenly over 30 days.</p>
        <div className="kicker">If you reject</div>
        <p style={{ margin: 0 }}>Backers take back their share of the {ada(raised - (raised * 3000n) / 10_000n)} not yet paid.</p>
        <div className="two">
          <button className="btn btn-ink" type="button" disabled>
            Approve
          </button>
          <button className="btn btn-soft" type="button" disabled>
            Reject
          </button>
        </div>
        <div className="fineprint">Your decision and your note are recorded on Cardano with the transaction.</div>
      </div>
    </Panel>
  );
}

function PaidPanel({ on, feeBps }: { on: boolean; feeBps: number }) {
  const tranche = (BigInt(EXAMPLE.goal) * 3000n) / 10_000n;
  const fee = (tranche * BigInt(feeBps)) / 10_000n;
  const total = Number(tranche - fee);
  const [paid, setPaid] = useState(total * 0.31);
  useEffect(() => {
    if (!on || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setPaid((p) => Math.min(total, p + total / (30 * 86_400) * 400)), 400);
    return () => clearInterval(t);
  }, [on, total]);
  return (
    <Panel id="paid" on={on}>
      <div>
        <div className="kicker">Part 1 approved</div>
        <h2 className="p-title">Your payout is on its way</h2>
        <div className="by">Paid out evenly over 30 days. Withdraw what has arrived whenever you like.</div>
      </div>
      <div className="card-w">
        <div className="meter-big num">{ada(BigInt(Math.floor(paid)))}</div>
        <div className="meter-sub">ready to withdraw, of {ada(BigInt(total))}</div>
        <div className="stream">
          <b style={{ width: `${(paid / total) * 100}%` }} />
        </div>
        <div className="two">
          <button className="btn btn-ink" type="button" disabled>
            Withdraw
          </button>
        </div>
        <div className="fineprint">
          Tranche fee: {ada(fee)} ({feeBps / 100}%), taken once when the part was approved.
        </div>
      </div>
    </Panel>
  );
}

function RefundPanel({ on }: { on: boolean }) {
  const back = splitPledge(EXAMPLE, 100n * 1_000_000n).at(-1)!;
  return (
    <Panel id="refund" on={on}>
      <div>
        <div className="kicker">Part 3 was not approved</div>
        <p className="letter">The rest of your money is coming back to you.</p>
        <div className="by">Parts 1 and 2 were delivered and paid. Part 3 was not, so the money set aside for it belongs to the backers again.</div>
      </div>
      <div className="card-w">
        <div className="tbar" role="img" aria-label="Parts 1 and 2 paid, part 3 returned to backers">
          {[30, 30].map((w, i) => (
            <div key={i} className="tseg paid" style={{ "--w": w } as CSSProperties}>
              <div className="fill" />
              <em>Paid</em>
            </div>
          ))}
          <div className="tseg back" style={{ "--w": 40 } as CSSProperties}>
            <div className="fill" />
            <em>Yours to take back</em>
          </div>
        </div>
        <div className="meter-big num" style={{ marginTop: 18 }}>
          {ada(back)}
        </div>
        <div className="meter-sub">your share of what was not paid out, on a 100 ADA pledge</div>
        <div className="two">
          <button className="btn btn-ink" type="button" disabled>
            Take back {ada(back)}
          </button>
        </div>
        <div className="fineprint">It goes straight to your wallet. There is no deadline.</div>
      </div>
    </Panel>
  );
}
