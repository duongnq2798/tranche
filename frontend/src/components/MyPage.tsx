"use client";
// Everything the connected wallet has a part in: payouts to withdraw, refunds
// to take back, pledges in progress, projects to review and projects it runs.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { ActionButton } from "@/components/actions/ActionButton";
import { ConnectInline } from "@/components/actions/Connect";
import { PhaseTag, TrancheBar, Untrusted } from "@/components/bits";
import { useWallet } from "@/lib/client/wallet";
import { type CampaignView, currencyView, type CurrencyView, dateOf, money, milestoneName, phaseOf, refundOf, relTime, titleOf } from "@/lib/view";

type Stream = { txHash: string; outputIndex: number; currency: CurrencyView; total: bigint; left: bigint; start: number; end: number };
type Held = { c: CampaignView; shares: bigint };
type Loaded = { mine: CampaignView[]; review: CampaignView[]; held: Held[]; streams: Stream[] };

/** What has streamed by `now` and not been withdrawn yet. */
export function claimable(s: Stream, now: number): bigint {
  if (now <= s.start) return 0n;
  const vested = now >= s.end ? s.total : (s.total * BigInt(Math.floor(now - s.start))) / BigInt(s.end - s.start);
  const taken = s.total - s.left;
  return vested > taken ? vested - taken : 0n;
}

export function MyPage() {
  const w = useWallet();
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(t);
  }, []);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/campaigns");
      const body = (await res.json()) as { ok: boolean; campaigns?: CampaignView[]; message?: string };
      if (!body.ok) throw new Error(body.message ?? "Projects could not be read.");
      const all = body.campaigns!;
      const k = await w.contract();
      const me = await w.key();
      const balances = await k.shareBalances(all.map((c) => c.id));
      const held: Held[] = [];
      for (const c of all) {
        const shares = balances.get(c.id) ?? 0n;
        if (shares > 0n) held.push({ c, shares });
      }
      // A tranche streams one asset: ADA, or the campaign's token (the ADA
      // that holds a token stream up is not counted as pay).
      const streams = (await k.listVestings(me.keyHash)).flatMap((v) => {
        const asset = v.datum.vesting[0];
        if (!asset) return [];
        const currency = currencyView(asset);
        return [
          {
            txHash: v.utxo.input.txHash,
            outputIndex: v.utxo.input.outputIndex,
            currency,
            total: asset.total,
            left: BigInt(v.utxo.output.amount.find((a) => a.unit === currency.unit)?.quantity ?? "0"),
            start: v.datum.startTime,
            end: v.datum.endTime,
          },
        ];
      });
      setData({
        mine: all.filter((c) => c.creatorKey === me.keyHash),
        review: all.filter((c) => c.reviewer.kind !== "committee" && c.reviewer.hash === me.keyHash && c.status.kind === "active"),
        held,
        streams,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [w]);

  useEffect(() => {
    if (w.connected) void load();
    else setData(null);
  }, [w.connected, load]);

  if (!w.connected) {
    return (
      <div className="card-w" style={{ maxWidth: 460 }}>
        <ConnectInline why="Connect your wallet to see your pledges, payouts and reviews. Nothing is sent until you confirm an action." />
      </div>
    );
  }
  if (error) {
    return (
      <div className="notice err" role="alert">
        <b>Your projects could not be loaded</b>
        {error}
        <div>
          <button type="button" className="btn btn-soft" style={{ marginTop: 10 }} onClick={() => void load()}>
            Try again
          </button>
        </div>
      </div>
    );
  }
  if (!data) {
    return (
      <div aria-busy="true">
        <span className="sr-only">Loading your projects…</span>
        <div className="skeleton" style={{ height: 120, marginBottom: 16 }} aria-hidden="true" />
        <div className="skeleton" style={{ height: 120 }} aria-hidden="true" />
      </div>
    );
  }

  const nothing = data.mine.length + data.review.length + data.held.length + data.streams.length === 0;
  return (
    <div>
      {nothing && (
        <div className="empty">
          <h2>Nothing here yet</h2>
          <p>Projects you back, launch or review will show up here.</p>
          <p>
            <Link className="btn btn-ink" href="/explore">
              Explore projects
            </Link>
          </p>
        </div>
      )}

      {data.streams.length > 0 && (
        <section className="section" aria-labelledby="pay-title">
          <h2 id="pay-title">Your payouts</h2>
          <div className="row-list">
            {data.streams.map((s) => {
              const ready = claimable(s, now);
              const pct = Number(((s.total - s.left + ready) * 1000n) / (s.total || 1n)) / 10;
              return (
                <div key={`${s.txHash}#${s.outputIndex}`} className="row-item" style={{ display: "block" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                    <div>
                      <div className="meter-big num" style={{ fontSize: 32 }}>
                        {money(s, ready)}
                      </div>
                      <div className="meter-sub" style={{ marginBottom: 10 }}>
                        ready to withdraw, of {money(s, s.total)} paid out from {dateOf(s.start)} to {dateOf(s.end)}
                      </div>
                    </div>
                  </div>
                  <div className="stream">
                    <b style={{ width: `${Math.min(100, pct)}%` }} />
                  </div>
                  {ready > 0n ? (
                    <ActionButton
                      label={`Withdraw ${money(s, ready)}`}
                      build={async () => {
                        const k = await w.contract();
                        const me = await w.key();
                        const v = (await k.listVestings(me.keyHash)).find((x) => x.utxo.input.txHash === s.txHash && x.utxo.input.outputIndex === s.outputIndex);
                        if (!v) throw new Error("This payout has already been withdrawn in full.");
                        return k.claim(v);
                      }}
                      done="Withdrawn to your wallet."
                      onDone={() => void load()}
                    />
                  ) : (
                    <p className="small muted" style={{ margin: "10px 0 0" }}>
                      {now < s.start ? `Payouts start ${dateOf(s.start)}.` : "Withdrawn up to now. More arrives every minute until the end date."}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {data.review.length > 0 && (
        <section className="section" aria-labelledby="rev-title">
          <h2 id="rev-title">Waiting for your review</h2>
          <div className="row-list">
            {data.review.map((c) => {
              const next = (c.status as { next: number }).next;
              return (
                <Link key={c.id} href={`/p/${c.id}`} className="row-item">
                  <span>
                    <b>
                      <Untrusted text={titleOf(c)} />
                    </b>
                    <span className="small muted" style={{ display: "block" }}>
                      Part {next + 1}: <bdi>{milestoneName(c, next)}</bdi>
                    </span>
                  </span>
                  <span className="small">decide {relTime(c.milestones[next]!.deadline, now)}</span>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {data.held.length > 0 && (
        <section className="section" aria-labelledby="back-title">
          <h2 id="back-title">Projects you back</h2>
          <div className="row-list">
            {data.held.map(({ c, shares }) => {
              const phase = phaseOf(c, now);
              return (
                <Link key={c.id} href={`/p/${c.id}`} className="row-item" style={{ display: "block" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 10 }}>
                    <b>
                      <Untrusted text={titleOf(c)} />
                    </b>
                    <PhaseTag phase={phase} c={c} />
                  </div>
                  <TrancheBar campaign={c} small />
                  <p className="small" style={{ margin: "10px 0 0" }}>
                    You backed {money(c, shares)}.
                    {phase === "failed" && (
                      <b style={{ color: "var(--back)" }}> {money(c, refundOf(c, shares))} is yours to take back.</b>
                    )}
                  </p>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {data.mine.length > 0 && (
        <section className="section" aria-labelledby="mine-title">
          <h2 id="mine-title">Projects you created</h2>
          <div className="row-list">
            {data.mine.map((c) => (
              <Link key={c.id} href={`/p/${c.id}`} className="row-item">
                <b>
                  <Untrusted text={titleOf(c)} />
                </b>
                <PhaseTag phase={phaseOf(c, now)} c={c} />
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
