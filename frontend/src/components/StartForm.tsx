"use client";
// Launch a project: the plan on the left, its live consequence on the right.
// Words go into the launch transaction's metadata; the money plan into the
// contract. Both are public and permanent, and the form says so.
import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import type { Reviewer } from "tranche-off-chain";

import { TxStatus } from "@/components/bits";
import { useTx } from "@/lib/client/tx";
import { useWallet } from "@/lib/client/wallet";
import { COVERS, type CoverName } from "@/lib/covers";
import { checkDraft, type Draft, endOfDay, MAX_MEMBERS } from "@/lib/terms";
import { ada, type CampaignView, dateOf, money, parseAda } from "@/lib/view";

import { ConnectInline } from "./actions/Connect";
import { TrancheBar } from "./bits";
import { Cover } from "./Cover";

type Limits = { title: number; summary: number; story: number; risks: number; reviewerName: number; link: number; milestone: number };

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

function initial(): Draft {
  return {
    title: "",
    summary: "",
    story: "",
    risks: "",
    link: "",
    reviewerName: "",
    reviewerKind: "wallet",
    reviewer: "",
    members: ["", "", ""],
    threshold: "2",
    goal: "1000",
    closes: day(14),
    streamDays: "30",
    milestones: [
      { name: "", percent: "30", date: day(45) },
      { name: "", percent: "30", date: day(90) },
      { name: "", percent: "40", date: day(135) },
    ],
  };
}

type Stablecoin = { unit: string; ticker: string; about: string };

export function StartForm({
  limits,
  reserve,
  feeBps,
  stablecoins = [],
}: {
  limits: Limits;
  reserve: string;
  feeBps: number;
  stablecoins?: Stablecoin[];
}) {
  const w = useWallet();
  const [d, setD] = useState<Draft>(initial);
  const [tried, setTried] = useState(false);
  const [cover, setCover] = useState<CoverName>("trail");
  /** "lovelace" for ADA, else a stablecoin's unit. */
  const [unit, setUnit] = useState("lovelace");
  const coin = stablecoins.find((s) => s.unit === unit);
  const ticker = coin?.ticker ?? "ADA";
  const [launched, setLaunched] = useState<string | null>(null);
  /** Which of the launch's transactions is in flight, when a committee needs its own first. */
  const [stage, setStage] = useState<"committee" | "project" | null>(null);
  /** A committee set up on an earlier try, reused while its members and threshold stay the same. */
  const madeCommittee = useRef<{ key: string; reviewer: Reviewer } | null>(null);
  const { phase, run, busy } = useTx();
  const { errors, terms } = useMemo(() => checkDraft(d, Date.now()), [d]);
  const err = (k: string) => (tried ? errors[k] : undefined);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const setM = (i: number, k: keyof Draft["milestones"][number], v: string) =>
    setD((x) => ({ ...x, milestones: x.milestones.map((m, j) => (j === i ? { ...m, [k]: v } : m)) }));

  const preview: CampaignView = {
    id: "draft",
    creatorAddress: "",
    creatorKey: "",
    reviewer: { kind: "key", hash: "" },
    currency: { unit, ticker },
    goal: (parseAda(d.goal) ?? 0n).toString(),
    raised: "0",
    released: "0",
    pool: "0",
    shares: "0",
    deadline: endOfDay(d.closes) || 0,
    streamMs: Number(d.streamDays) * 86_400_000 || 0,
    feeBps,
    milestones: d.milestones.map((m) => ({ bps: Math.max(1, Math.round(Number(m.percent) * 100) || 1), deadline: endOfDay(m.date) || 0 })),
    status: { kind: "fundraising" },
    content: { title: d.title, summary: d.summary, milestones: d.milestones.map((m) => m.name), cover },
    utxo: { txHash: "", outputIndex: 0 },
    launchTx: null,
    pending: { count: 0, lovelace: "0" },
  };

  const useMine = async () => {
    try {
      const k = await w.key();
      set("reviewer", k.address);
      set("reviewerName", d.reviewerName || "Me, for a test run");
    } catch {
      /* not connected */
    }
  };

  const keyOf = async (r: string) => {
    const { paymentKeyHash } = await import("tranche-off-chain");
    return /^[0-9a-f]{56}$/i.test(r) ? r.toLowerCase() : paymentKeyHash(r);
  };

  const launch = async () => {
    setTried(true);
    if (!terms) return;
    let reviewer: Reviewer;
    if (d.reviewerKind === "committee") {
      const members = d.members.map((m) => m.trim());
      const key = `${members.join(",")}/${d.threshold}`;
      if (madeCommittee.current?.key !== key) {
        setStage("committee");
        let made: Reviewer | null = null;
        const hash = await run(async () => {
          const r = await w.setUpCommittee(await Promise.all(members.map(keyOf)), Number(d.threshold));
          made = r.reviewer;
          return r.built;
        });
        if (!hash || !made) return;
        madeCommittee.current = { key, reviewer: made };
        // Give the wallet a moment to see that the committee spent two of its coins.
        await new Promise((r) => setTimeout(r, 8_000));
      }
      reviewer = madeCommittee.current!.reviewer;
    } else {
      reviewer = { kind: "authorizer", credential: { kind: "key", hash: await keyOf(d.reviewer.trim()) } };
    }
    setStage(d.reviewerKind === "committee" ? "project" : null);
    await run(async () => {
      const k = await w.contract();
      const { currencyOfUnit } = await import("tranche-off-chain");
      const { built, campaignId } = await k.launch({
        currency: currencyOfUnit(unit),
        goal: terms.goal,
        deadline: terms.deadline,
        streamMs: terms.streamMs,
        milestones: terms.milestones.map(({ bps, deadline }) => ({ bps, deadline })),
        reviewer,
        content: {
          title: d.title,
          summary: d.summary,
          story: d.story || undefined,
          risks: d.risks || undefined,
          link: d.link || undefined,
          reviewerName: d.reviewerName || undefined,
          milestones: terms.milestones.map((m) => m.name),
          cover,
        },
      });
      setLaunched(campaignId);
      return built;
    });
  };

  const field = (k: "title" | "summary" | "story" | "risks" | "link" | "reviewerName", label: string, help?: string, area?: boolean) => (
    <label className="field">
      <span>{label}</span>
      {area ? (
        <textarea className="textarea" maxLength={limits[k]} value={d[k]} onChange={(e) => set(k, e.target.value)} aria-invalid={!!err(k)} />
      ) : (
        <input className="input" maxLength={limits[k]} value={d[k]} onChange={(e) => set(k, e.target.value)} aria-invalid={!!err(k)} />
      )}
      {err(k) ? <small style={{ color: "var(--danger)" }}>{err(k)}</small> : help && <small>{help}</small>}
    </label>
  );

  return (
    <div className="wizard">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void launch();
        }}
        noValidate
      >
        <section className="card-w">
          <h2 className="serif" style={{ fontSize: 28, margin: "0 0 16px" }}>
            1. What you are raising for
          </h2>
          {field("title", "Title")}
          {field("summary", "In one or two sentences", "Shown on the project card.", true)}
          {field("story", "The full story (optional)", undefined, true)}
          {field("risks", "What could go wrong (optional)", "Backers trust plans that name their risks.", true)}
          {field("link", "A link to more (optional)", "Shown as plain text, never as a clickable link.")}
          <fieldset className="field cover-pick">
            <legend>Cover picture</legend>
            <div>
              {(Object.keys(COVERS) as CoverName[]).map((name) => (
                <label key={name} className={cover === name ? "on" : undefined}>
                  <input type="radio" name="cover" value={name} checked={cover === name} onChange={() => setCover(name)} />
                  <Cover name={name} />
                  <span>{COVERS[name]}</span>
                </label>
              ))}
            </div>
            <small>Drawn by Tranche, so your page loads no image from anywhere else.</small>
          </fieldset>
        </section>

        <section className="card-w" style={{ marginTop: 20 }}>
          <h2 className="serif" style={{ fontSize: 28, margin: "0 0 16px" }}>
            2. The money plan
          </h2>
          {stablecoins.length > 0 && (
            <fieldset className="field coin-pick">
              <legend>Raise in</legend>
              <div>
                {[{ unit: "lovelace", ticker: "ADA", about: "Cardano's own currency" }, ...stablecoins].map((s) => (
                  <label key={s.unit} className={unit === s.unit ? "on" : undefined}>
                    <input type="radio" name="currency" value={s.unit} checked={unit === s.unit} onChange={() => setUnit(s.unit)} />
                    <b>{s.ticker}</b>
                    <span>{s.about}</span>
                  </label>
                ))}
              </div>
              <small>
                Backers pledge, you are paid, and refunds go back in this currency. A dollar stablecoin keeps the goal steady while
                ADA&apos;s price moves.
              </small>
            </fieldset>
          )}
          <div className="pair">
            <label className="field">
              <span>Goal</span>
              <div className="amount" style={{ height: 46 }}>
                <input inputMode="decimal" value={d.goal} onChange={(e) => set("goal", e.target.value)} aria-invalid={!!err("goal")} style={{ fontSize: 18 }} />
                <span>{ticker}</span>
              </div>
              {err("goal") && <small style={{ color: "var(--danger)" }}>{err("goal")}</small>}
            </label>
            <label className="field">
              <span>Collection closes</span>
              <input className="input" type="date" value={d.closes} onChange={(e) => set("closes", e.target.value)} aria-invalid={!!err("closes")} />
              {err("closes") && <small style={{ color: "var(--danger)" }}>{err("closes")}</small>}
            </label>
          </div>
          <p className="small muted" style={{ margin: "0 0 12px" }}>
            Milestones: each releases its share of what was raised once it is approved.
          </p>
          {d.milestones.map((m, i) => (
            <div key={i} className="ms-edit">
              <label className="field" style={{ margin: 0 }}>
                <span>Milestone {i + 1}</span>
                <input className="input" maxLength={limits.milestone} value={m.name} onChange={(e) => setM(i, "name", e.target.value)} aria-invalid={!!err(`m${i}.name`)} placeholder="What will be done" />
              </label>
              <label className="field" style={{ margin: 0 }}>
                <span>Share %</span>
                <input className="input" inputMode="decimal" value={m.percent} onChange={(e) => setM(i, "percent", e.target.value)} aria-invalid={!!err(`m${i}.percent`)} />
              </label>
              <label className="field date" style={{ margin: 0 }}>
                <span>Review by</span>
                <input className="input" type="date" value={m.date} onChange={(e) => setM(i, "date", e.target.value)} aria-invalid={!!err(`m${i}.date`)} />
              </label>
              <button
                type="button"
                className="icon-btn"
                aria-label={`Remove milestone ${i + 1}`}
                disabled={d.milestones.length === 1}
                onClick={() => setD((x) => ({ ...x, milestones: x.milestones.filter((_, j) => j !== i) }))}
              >
                ×
              </button>
              {(err(`m${i}.name`) || err(`m${i}.percent`) || err(`m${i}.date`)) && (
                <small style={{ gridColumn: "1 / -1", color: "var(--danger)", fontSize: 12.5 }}>
                  {err(`m${i}.name`) ?? err(`m${i}.percent`) ?? err(`m${i}.date`)}
                </small>
              )}
            </div>
          ))}
          {err("milestones") && (
            <p className="small" style={{ color: "var(--danger)" }}>
              {err("milestones")}
            </p>
          )}
          <button
            type="button"
            className="btn btn-soft"
            onClick={() => setD((x) => ({ ...x, milestones: [...x.milestones, { name: "", percent: "", date: "" }] }))}
            disabled={d.milestones.length >= 10}
          >
            Add a milestone
          </button>
          <label className="field" style={{ marginTop: 18, maxWidth: 240 }}>
            <span>Each approved part is paid out over</span>
            <div className="amount" style={{ height: 46 }}>
              <input inputMode="numeric" value={d.streamDays} onChange={(e) => set("streamDays", e.target.value)} style={{ fontSize: 18 }} aria-invalid={!!err("streamDays")} />
              <span>days</span>
            </div>
            {err("streamDays") && <small style={{ color: "var(--danger)" }}>{err("streamDays")}</small>}
          </label>
        </section>

        <section className="card-w" style={{ marginTop: 20 }}>
          <h2 className="serif" style={{ fontSize: 28, margin: "0 0 16px" }}>
            3. Who reviews each milestone
          </h2>
          <div className="choice" role="radiogroup" aria-label="Who reviews">
            {(
              [
                ["wallet", "One reviewer", "A person or organisation you trust signs each approval."],
                ["committee", "A committee", "Several reviewers; a set number of them must sign together."],
              ] as const
            ).map(([kind, title, text]) => (
              <label key={kind} className={d.reviewerKind === kind ? "on" : undefined}>
                <input type="radio" name="reviewerKind" checked={d.reviewerKind === kind} onChange={() => set("reviewerKind", kind)} />
                <b>{title}</b>
                <small>{text}</small>
              </label>
            ))}
          </div>
          {field("reviewerName", d.reviewerKind === "committee" ? "The committee’s name" : "Reviewer’s name", "Who they are, in words backers recognise.")}
          {d.reviewerKind === "wallet" ? (
            <>
              <label className="field">
                <span>Reviewer’s wallet address</span>
                <input className="input mono" value={d.reviewer} onChange={(e) => set("reviewer", e.target.value.trim())} aria-invalid={!!err("reviewer")} placeholder="addr_test1…" />
                {err("reviewer") ? (
                  <small style={{ color: "var(--danger)" }}>{err("reviewer")}</small>
                ) : (
                  <small>Only this wallet can approve. It is fixed at launch and can never be changed.</small>
                )}
              </label>
              {w.connected && (
                <button type="button" className="btn-text small" onClick={useMine}>
                  Use my own wallet, for a test run
                </button>
              )}
            </>
          ) : (
            <>
              {d.members.map((m, i) => (
                <div key={i} className="member-row">
                  <label className="field" style={{ margin: 0 }}>
                    <span>Member {i + 1}’s wallet address</span>
                    <input
                      className="input mono"
                      value={m}
                      onChange={(e) => set("members", d.members.map((x, j) => (j === i ? e.target.value.trim() : x)))}
                      aria-invalid={!!err(`member${i}`)}
                      aria-describedby={err(`member${i}`) ? `member${i}-err` : undefined}
                      placeholder="addr_test1…"
                    />
                  </label>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={`Remove member ${i + 1}`}
                    disabled={d.members.length <= 2}
                    onClick={() => setD((x) => ({ ...x, members: x.members.filter((_, j) => j !== i), threshold: String(Math.min(Number(x.threshold) || 2, Math.max(2, x.members.length - 1))) }))}
                  >
                    ×
                  </button>
                  {err(`member${i}`) && (
                    <small id={`member${i}-err`} style={{ gridColumn: "1 / -1", color: "var(--danger)", fontSize: 12.5 }}>
                      {err(`member${i}`)}
                    </small>
                  )}
                </div>
              ))}
              {err("members") && (
                <p className="small" style={{ color: "var(--danger)" }}>
                  {err("members")}
                </p>
              )}
              <button type="button" className="btn btn-soft" onClick={() => set("members", [...d.members, ""])} disabled={d.members.length >= MAX_MEMBERS}>
                Add a member
              </button>
              <label className="field" style={{ marginTop: 18, marginBottom: 10, maxWidth: 240 }}>
                <span>Signatures needed to approve</span>
                <div className="amount" style={{ height: 46 }}>
                  <select value={d.threshold} onChange={(e) => set("threshold", e.target.value)} aria-invalid={!!err("threshold")} style={{ fontSize: 18 }}>
                    {Array.from({ length: Math.max(1, d.members.length - 1) }, (_, i) => String(i + 2)).map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                  <span>of {d.members.length}</span>
                </div>
                {err("threshold") && <small style={{ color: "var(--danger)" }}>{err("threshold")}</small>}
              </label>
              <p className="small muted" style={{ margin: 0 }}>
                No single member can release money. The members are fixed at launch: nobody can add or remove one later. Launching takes two
                signatures in your wallet, one to set up the committee and one to launch the project; about 6 ADA stays with the committee’s
                records.
              </p>
            </>
          )}
        </section>
      </form>

      <aside>
        <div className="card-w">
          <div className="p-cover" style={{ margin: "-20px -20px 16px", borderRadius: "18px 18px 0 0", overflow: "hidden" }}>
            <Cover name={cover} />
          </div>
          <div className="kicker">Preview</div>
          <h3 className="p-title" style={{ fontSize: 26 }}>
            <bdi>{d.title || "Your project"}</bdi>
          </h3>
          <TrancheBar campaign={preview} />
          <ul className="rows">
            <li>
              <span>Goal</span>
              <b className="num">{money(preview, preview.goal)}</b>
            </li>
            <li>
              <span>Collection closes</span>
              <b>{preview.deadline ? dateOf(preview.deadline) : "—"}</b>
            </li>
            <li>
              <span>Reserve, returned when you close</span>
              <b className="num">{ada(reserve)}</b>
            </li>
            <li>
              <span>Tranche fee</span>
              <b>{feeBps / 100}% of each payout</b>
            </li>
          </ul>
          {!w.connected ? (
            <div style={{ marginTop: 14 }}>
              <ConnectInline why="Connect the wallet that will receive the payouts." />
            </div>
          ) : (
            <>
              <button type="button" className="btn btn-ink" style={{ width: "100%", height: 50, marginTop: 14 }} disabled={busy || (phase.kind === "done" && !!launched)} onClick={() => void launch()}>
                Launch the project
              </button>
              {tried && Object.keys(errors).length > 0 && (
                <div className="status err" role="alert">
                  {Object.keys(errors).length === 1 ? "One thing needs fixing" : `${Object.keys(errors).length} things need fixing`} before launch.
                </div>
              )}
              {stage && phase.kind !== "idle" && (
                <p className="small muted" style={{ margin: "12px 0 0" }}>
                  {stage === "committee" ? "Step 1 of 2: setting up the committee." : "Step 2 of 2: launching the project."}
                </p>
              )}
              <TxStatus phase={phase} network={w.config.network} done={stage === "committee" ? "Committee set up." : "Launched."} />
              {phase.kind === "done" && launched && (
                <Link className="btn btn-soft" style={{ width: "100%", marginTop: 8 }} href={`/p/${launched}`}>
                  Open your project page
                </Link>
              )}
            </>
          )}
          {w.config.network === "mainnet" && (
            <p className="real-money" role="note">
              <b>This is Cardano mainnet: backers will send real money.</b> The contracts have automated tests and preprod runs, but no independent audit yet. Use amounts you could afford to lose. <Link href="/protection">What protects you</Link>
            </p>
          )}
          <p className="fineprint">
            Everything you write here is stored publicly on Cardano with the launch and cannot be edited later. The money plan and the reviewer are
            fixed by the contract.
          </p>
        </div>
      </aside>
    </div>
  );
}

