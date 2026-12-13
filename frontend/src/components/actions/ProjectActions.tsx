"use client";
import Link from "next/link";
// The side panel of a project: what the connected person can do now, given
// the campaign's phase and their role in it. Every action is one transaction.
import { useCallback, useEffect, useState } from "react";

import { HoldButton } from "@/components/HoldButton";
import { TxStatus } from "@/components/bits";
import { useTx } from "@/lib/client/tx";
import { useWallet } from "@/lib/client/wallet";
import { ada, type CampaignView, money, durationOf, milestoneName, parseAda, phaseOf, refundOf, splitPledge } from "@/lib/view";

import { ActionButton } from "./ActionButton";
import { ConnectInline } from "./Connect";

type Me = { address: string; keyHash: string };
type MyOrder = { txHash: string; outputIndex: number; amount: bigint };

export function ProjectActions({ c, minPledge, deposit }: { c: CampaignView; minPledge: string; deposit: string }) {
  const w = useWallet();
  const [me, setMe] = useState<Me | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!w.connected) return setMe(null);
    w.key().then(setMe, () => setMe(null));
  }, [w, w.connected]);

  const phase = phaseOf(c, now);
  const isCreator = !!me && me.keyHash === c.creatorKey;
  const isReviewer = !!me && c.reviewer.kind !== "committee" && me.keyHash === c.reviewer.hash;

  if (!w.config.settings) {
    return (
      <div className="card-w">
        <div className="notice">Tranche is not deployed on {w.config.network} yet, so nothing can be sent.</div>
      </div>
    );
  }

  return (
    <div className="card-w">
      {phase === "collecting" && <PledgeBox c={c} min={BigInt(minPledge)} deposit={BigInt(deposit)} connected={!!w.connected} />}

      {phase === "settling" && (
        <>
          <div className="kicker">Collection closed</div>
          <p style={{ margin: "0 0 4px" }}>
            {BigInt(c.raised) >= BigInt(c.goal)
              ? "The goal was reached. Settling starts the milestone reviews."
              : "The goal was not reached. Settling lets every backer take their pledge back."}{" "}
            Anyone can settle it.
          </p>
          {w.connected ? (
            <ActionButton
              label="Settle the collection"
              build={async () => (await w.contract()).finalize(c.id)}
              done="Settled."
            />
          ) : (
            <ConnectInline why="Connect a wallet to settle. It costs only the network fee." />
          )}
        </>
      )}

      {(phase === "review" || phase === "overdue") && (
        <ReviewBox c={c} overdue={phase === "overdue"} isReviewer={isReviewer} connected={!!w.connected} />
      )}

      {phase === "failed" && <RefundBox c={c} connected={!!w.connected} />}

      {phase === "completed" && (
        <>
          <div className="kicker">All milestones approved</div>
          <p style={{ margin: 0 }}>Every part was reviewed and paid out to the creator.</p>
        </>
      )}

      {(phase === "collecting" || phase === "settling") && w.connected && me && <MyOrders c={c} me={me} />}

      {isCreator && <CreatorBox c={c} phase={phase} />}
    </div>
  );
}

function PledgeBox({ c, min, deposit, connected }: { c: CampaignView; min: bigint; deposit: bigint; connected: boolean }) {
  const w = useWallet();
  const [text, setText] = useState("");
  const [hint, setHint] = useState("");
  const { phase, run, busy } = useTx();
  const amount = parseAda(text);
  const ok = amount !== null && amount >= min;
  const parts = splitPledge(c, amount ?? 0n);
  return (
    <>
      <label className="field" htmlFor="pledge-amt">
        <span>You back</span>
      </label>
      <div className="amount">
        <input
          id="pledge-amt"
          inputMode="decimal"
          placeholder={String(Number(min) / 1e6)}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setHint("");
          }}
          aria-describedby="pledge-split pledge-help"
          disabled={busy}
        />
        <span>{c.currency.ticker}</span>
      </div>
      <ul className="rows" id="pledge-split">
        {parts.map((p, i) => (
          <li key={i}>
            <span>
              Paid when “<bdi>{milestoneName(c, i)}</bdi>” is approved
            </span>
            <b className="num">{money(c, p)}</b>
          </li>
        ))}
        <li>
          <span>Deposit, returned with your receipt tokens</span>
          <b className="num">{ada(deposit)}</b>
        </li>
      </ul>
      {connected ? (
        <>
          <HoldButton
            label={amount === null ? "Enter an amount" : ok ? `Hold to back ${money(c, amount)}` : `The smallest pledge is ${money(c, min)}`}
            disabled={!ok || phase.kind === "done"}
            busy={busy}
            onHint={setHint}
            onConfirm={() => {
              setHint("");
              void run(async () => (await w.contract()).pledge(c.id, amount!));
            }}
          />
          {hint && phase.kind === "idle" ? (
            <div className="status">{hint}</div>
          ) : (
            <TxStatus phase={phase} network={w.config.network} done="Your pledge is in line." />
          )}
          {phase.kind === "done" && (
            <p className="small muted" style={{ margin: "6px 0 0" }}>
              It joins the pot at the next round{w.config.keeper ? ", usually within a few minutes" : ""}. Until then you can take it back below.
            </p>
          )}
        </>
      ) : (
        <div style={{ marginTop: 14 }}>
          <ConnectInline why="Connect a Cardano wallet to back this project." />
        </div>
      )}
{w.config.network === "mainnet" && (
        <p className="real-money" role="note">
          <b>This is Cardano mainnet: pledges are real money.</b> The contracts have automated tests and preprod runs, but no independent audit yet. Use amounts you could afford to lose. <Link href="/protection">What protects you</Link>
        </p>
      )}
      <div className="fineprint" id="pledge-help">
        Goal not reached when collection closes? Everyone takes their pledge back. A milestone fails later? You take back your share of what was
        not paid. Tranche keeps {c.feeBps / 100}% of each payout to the creator.
      </div>
      {c.pending.count > 0 && (
        <div style={{ marginTop: 18 }}>
          <div className="kicker">
            {c.pending.count} pledge{c.pending.count === 1 ? "" : "s"} waiting ({money(c, c.pending.lovelace)})
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            {w.config.keeper
              ? "Tranche adds waiting pledges to the pot every couple of minutes. Anyone can also do it now, paying only the network fee."
              : "Pledges join the pot in rounds that anyone can run. You pay only the network fee."}
          </p>
          {connected && (
            <ActionButton
              tone="soft"
              label="Add waiting pledges now"
              build={async () => (await w.contract()).batch(c.id)}
              done="Pledges added to the pot."
            />
          )}
        </div>
      )}
    </>
  );
}

function MyOrders({ c, me }: { c: CampaignView; me: Me }) {
  const w = useWallet();
  const [orders, setOrders] = useState<MyOrder[] | null>(null);
  const load = useCallback(() => {
    w.contract()
      .then((k) => k.listPledges(c.id))
      .then((list) =>
        setOrders(
          list
            .filter((o) => o.datum.backer.hash === me.keyHash)
            .map((o) => ({ txHash: o.utxo.input.txHash, outputIndex: o.utxo.input.outputIndex, amount: o.datum.amount })),
        ),
      )
      .catch(() => setOrders([]));
  }, [c.id, me.keyHash, w]);
  useEffect(load, [load]);
  if (!orders || orders.length === 0) return null;
  return (
    <div style={{ marginTop: 22 }}>
      <div className="kicker">Your pledges waiting to join</div>
      {orders.map((o) => (
        <div key={`${o.txHash}#${o.outputIndex}`} style={{ marginTop: 8 }}>
          <div className="small">
            <b className="num">{money(c, o.amount)}</b> plus the deposit
          </div>
          <ActionButton
            tone="soft"
            label="Take this pledge back"
            build={async () => {
              const k = await w.contract();
              const order = (await k.listPledges(c.id)).find((x) => x.utxo.input.txHash === o.txHash && x.utxo.input.outputIndex === o.outputIndex);
              if (!order) throw new Error("This pledge already joined the pot, so it can no longer be taken back here.");
              return k.cancelPledge(order);
            }}
            done="Pledge returned to your wallet."
            onDone={load}
          />
        </div>
      ))}
    </div>
  );
}

function ReviewBox({ c, overdue, isReviewer, connected }: { c: CampaignView; overdue: boolean; isReviewer: boolean; connected: boolean }) {
  const w = useWallet();
  const [note, setNote] = useState("");
  const [evidence, setEvidence] = useState("");
  const next = c.status.kind === "active" ? c.status.next : 0;
  const raised = BigInt(c.raised);
  const cum = c.milestones.slice(0, next + 1).reduce((a, m) => a + m.bps, 0);
  const tranche = (raised * BigInt(cum)) / 10_000n - BigInt(c.released);
  const fee = (tranche * BigInt(c.feeBps)) / 10_000n;
  const decision = () => ({ note: note.trim() || undefined, evidence: evidence.trim() || undefined });
  const days = durationOf(c.streamMs);

  if (overdue) {
    return (
      <>
        <div className="kicker">Review overdue</div>
        <p style={{ margin: 0 }}>
          “<bdi>{milestoneName(c, next)}</bdi>” was not approved in time. Anyone can now end the payouts, so backers can take back the{" "}
          {money(c, BigInt(c.pool))} not yet paid.
        </p>
        {connected ? (
          <ActionButton
            label="End payouts"
            confirm="This ends the project for good. Backers can then take back what was not paid. It cannot be undone."
            build={async () => (await w.contract()).reject(c.id, undefined, { note: "Milestone deadline passed without approval." })}
            done="Payouts ended. Backers can now take back their share."
          />
        ) : (
          <ConnectInline why="Connect a wallet to end the payouts. It costs only the network fee." />
        )}
      </>
    );
  }

  return (
    <>
      <div className="kicker">Waiting for review</div>
      <p style={{ margin: "0 0 6px" }}>
        Part {next + 1}: <bdi>{milestoneName(c, next)}</bdi>
      </p>
      <ul className="rows">
        <li>
          <span>If approved, paid to the creator</span>
          <b className="num">{money(c, tranche - fee)}</b>
        </li>
        <li>
          <span>Paid out over</span>
          <b>{days}</b>
        </li>
        <li>
          <span>If rejected, back to backers</span>
          <b className="num">{money(c, BigInt(c.pool))}</b>
        </li>
      </ul>
      {c.reviewer.kind === "committee" ? (
        <p className="fineprint">This project is reviewed by a committee. Its members approve together from their shared wallet.</p>
      ) : isReviewer ? (
        <div style={{ marginTop: 16 }}>
          <label className="field">
            <span>Note for backers</span>
            <textarea className="textarea" maxLength={1500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What you checked, and what you found." />
            <small>Recorded on Cardano with your decision. Anyone can read it.</small>
          </label>
          <label className="field">
            <span>Where the evidence is</span>
            <input className="input" maxLength={300} value={evidence} onChange={(e) => setEvidence(e.target.value)} placeholder="A link or a place, shown as plain text" />
          </label>
          <ActionButton
            label="Approve"
            confirm={`Approving pays ${money(c, tranche - fee)} to the creator over ${days}. It cannot be undone.`}
            build={async () => (await w.contract()).approve(c.id, undefined, decision())}
            done="Approved. The payout has started."
          />
          <ActionButton
            tone="soft"
            label="Reject"
            confirm="Rejecting ends the project. Backers can then take back what was not paid. It cannot be undone."
            build={async () => (await w.contract()).reject(c.id, undefined, decision())}
            done="Rejected. Backers can now take back their share."
          />
        </div>
      ) : (
        <p className="fineprint">
          Only the named reviewer can approve or reject before {new Date(c.milestones[next]!.deadline).toLocaleDateString()}. After that date, anyone
          can end the payouts.
        </p>
      )}
    </>
  );
}

function RefundBox({ c, connected }: { c: CampaignView; connected: boolean }) {
  const w = useWallet();
  const [shares, setShares] = useState<bigint | null>(null);
  const load = useCallback(() => {
    if (!connected) return;
    w.contract()
      .then((k) => k.shareBalance(c.id))
      .then(setShares, () => setShares(0n));
  }, [c.id, connected, w]);
  useEffect(load, [load]);
  const payout = shares ? refundOf(c, shares) : 0n;
  if (c.pool === "0") {
    return (
      <>
        <div className="kicker">Payouts ended</div>
        <p className="letter" style={{ fontSize: 26 }}>
          Every backer has taken back their share.
        </p>
        <p className="small muted" style={{ margin: 0 }}>
          Nothing is left in this project. What was paid before it stopped stays with the creator.
        </p>
      </>
    );
  }
  return (
    <>
      <div className="kicker">Payouts ended</div>
      <p className="letter" style={{ fontSize: 26 }}>
        What was not paid belongs to the backers again.
      </p>
      <p className="small muted" style={{ margin: 0 }}>
        {money(c, BigInt(c.pool))} is waiting to be taken back. There is no deadline.
      </p>
      {!connected ? (
        <div style={{ marginTop: 14 }}>
          <ConnectInline why="Connect the wallet you backed with to see your share." />
        </div>
      ) : shares === null ? (
        <div className="skeleton" style={{ height: 46, marginTop: 14 }} aria-hidden="true" />
      ) : shares === 0n ? (
        <p className="small" style={{ marginTop: 14 }}>
          This wallet holds no receipt tokens for this project, so there is nothing for it to take back.
        </p>
      ) : (
        <>
          <div className="meter-big num" style={{ marginTop: 16 }}>
            {money(c, payout)}
          </div>
          <div className="meter-sub">your share</div>
          <ActionButton
            label={`Take back ${money(c, payout)}`}
            build={async () => (await (await w.contract()).refund(c.id)).built}
            done="Sent back to your wallet."
            onDone={load}
          />
        </>
      )}
    </>
  );
}

function CreatorBox({ c, phase }: { c: CampaignView; phase: ReturnType<typeof phaseOf> }) {
  const w = useWallet();
  const canClose = phase === "completed" || (phase === "failed" && c.shares === "0");
  if (phase !== "collecting" && !canClose && phase !== "review") return null;
  return (
    <div style={{ marginTop: 26, paddingTop: 18, borderTop: "1px solid var(--hair)" }}>
      <div className="kicker">You created this project</div>
      {phase === "collecting" && (
        <ActionButton
          tone="soft"
          label="Call off the project"
          confirm="Calling it off ends collection now. Every backer can take their pledge back. It cannot be undone."
          build={async () => (await w.contract()).cancel(c.id)}
          done="Called off. Backers can take their pledges back."
        />
      )}
      {phase === "review" && (
        <p className="small muted" style={{ margin: 0 }}>
          Payouts from approved parts arrive on your <a href="/me">My pledges</a> page.
        </p>
      )}
      {canClose && (
        <ActionButton
          tone="soft"
          label="Close and take back the reserve"
          build={async () => (await w.contract()).close(c.id)}
          done="Closed. The reserve is back in your wallet."
        />
      )}
    </div>
  );
}
