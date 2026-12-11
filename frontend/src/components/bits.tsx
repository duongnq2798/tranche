// Small shared pieces: the tranche bar, untrusted text, state tags, the
// landscape, the transaction status line. Server-safe (no hooks).
import type { CSSProperties, ReactNode } from "react";

import { explorerTx, type PublicConfig } from "@/lib/config";
import { PHASE_TEXT, type TxPhase } from "@/lib/tx-phase";
import { type CampaignView, milestoneName, type Phase, PHASE_LABEL, PHASE_TONE, type Segment, segmentsOf } from "@/lib/view";

const SEG_WORD: Record<Segment["state"], string> = {
  collecting: "",
  locked: "Locked",
  next: "Up for review",
  paid: "Paid",
  back: "Returned",
};

/** The money plan as one bar: a slice per milestone, in the state the chain says. */
export function TrancheBar({ campaign, small, labels = true }: { campaign: CampaignView; small?: boolean; labels?: boolean }) {
  const segs = segmentsOf(campaign);
  const summary = segs
    .map((s, i) => `${milestoneName(campaign, i)}: ${s.bps / 100}%${SEG_WORD[s.state] ? `, ${SEG_WORD[s.state].toLowerCase()}` : ""}`)
    .join("; ");
  return (
    <div>
      <div className={`tbar${small ? " sm" : ""}`} role="img" aria-label={`Money plan. ${summary}.`}>
        {segs.map((s, i) => {
          const full = s.state === "collecting" && s.fill >= 0.5;
          const cls = s.state === "collecting" ? (full ? "full" : "") : s.state === "next" ? "locked next" : s.state;
          return (
            <div key={i} className={`tseg ${cls}`} style={{ "--w": s.bps, "--f": s.fill } as CSSProperties}>
              <div className="fill" />
              {!small && (
                <em>
                  {SEG_WORD[s.state] ? `${SEG_WORD[s.state]} · ` : ""}
                  {s.bps / 100}%
                </em>
              )}
            </div>
          );
        })}
      </div>
      {labels && !small && (
        <div className="tlegend" aria-hidden="true">
          {segs.map((s, i) => (
            <span key={i} style={{ "--w": s.bps } as CSSProperties}>
              <Untrusted text={milestoneName(campaign, i)} />
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** Text someone else wrote on chain: plain text, direction isolated, never a link. */
export function Untrusted({ text, className }: { text: string; className?: string }) {
  return <bdi className={className}>{text}</bdi>;
}

export function PhaseTag({ phase, c }: { phase: Phase; c?: Pick<CampaignView, "pool"> }) {
  // A failed campaign whose pool is empty has already given everything back.
  const label = phase === "failed" && c?.pool === "0" ? "Money returned" : PHASE_LABEL[phase];
  return <span className={`state ${PHASE_TONE[phase]}`}>{label}</span>;
}

/** What is happening with a transaction, in words, with proof once it is in. */
export function TxStatus({ phase, network, done }: { phase: TxPhase; network: PublicConfig["network"]; done?: ReactNode }) {
  if (phase.kind === "idle") return <div className="status" role="status" aria-live="polite" />;
  if (phase.kind === "error") {
    return (
      <div className="status err" role="alert">
        {phase.message}
      </div>
    );
  }
  if (phase.kind === "done") {
    return (
      <div className="status receipt" role="status" aria-live="polite">
        <b>{done ?? "Done."}</b>{" "}
        Recorded on Cardano at {new Date(phase.at).toLocaleTimeString()}.{" "}
        <a href={explorerTx(network, phase.hash)} target="_blank" rel="noopener noreferrer">
          See the transaction
        </a>
      </div>
    );
  }
  return (
    <div className="status" role="status" aria-live="polite">
      {PHASE_TEXT[phase.kind]}
      {phase.kind === "sent" && (
        <>
          {" "}
          <a href={explorerTx(network, phase.hash)} target="_blank" rel="noopener noreferrer" className="btn-text">
            Track it
          </a>
        </>
      )}
    </div>
  );
}

export function Logo() {
  return (
    <svg width="22" height="16" viewBox="0 0 22 16" aria-hidden="true">
      <rect x="0" y="9" width="5" height="7" rx="1.5" fill="currentColor" opacity=".45" />
      <rect x="8" y="5" width="5" height="11" rx="1.5" fill="currentColor" opacity=".7" />
      <rect x="16" y="0" width="6" height="16" rx="1.5" fill="currentColor" />
    </svg>
  );
}

/** The sunset range with the dashed trail and its three milestone waypoints. */
export function Landscape({ id = "ls", lift = 230 }: { id?: string; lift?: number }) {
  return (
    <svg className="scene" viewBox="0 0 1440 1080" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1C150F" />
          <stop offset=".5" stopColor="#2E2017" />
          <stop offset=".74" stopColor="#5A3220" />
          <stop offset=".86" stopColor="#7E4326" />
          <stop offset="1" stopColor="#2A1A11" />
        </linearGradient>
        <radialGradient id={`${id}-sun`} cx=".62" cy=".8" r=".55">
          <stop offset="0" stopColor="#E8955E" stopOpacity=".5" />
          <stop offset=".5" stopColor="#C0653A" stopOpacity=".12" />
          <stop offset="1" stopColor="#C0653A" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-lit`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#D98A5C" />
          <stop offset=".35" stopColor="#9C4F2C" />
          <stop offset="1" stopColor="#3A2418" />
        </linearGradient>
        <linearGradient id={`${id}-mid`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4A2D1E" />
          <stop offset="1" stopColor="#2A1B12" />
        </linearGradient>
        <linearGradient id={`${id}-near`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2B1D14" />
          <stop offset="1" stopColor="#1C150F" />
        </linearGradient>
        <linearGradient id={`${id}-fade`} x1="0" y1="0" x2="0" y2="1">
          <stop offset=".6" stopColor="#281E15" stopOpacity="0" />
          <stop offset="1" stopColor="#281E15" />
        </linearGradient>
      </defs>
      <rect width="1440" height="1080" fill={`url(#${id}-sky)`} />
      <rect width="1440" height="1080" fill={`url(#${id}-sun)`} />
      <g transform={`translate(0 ${lift})`}>
        <path d="M0 600 L120 560 L210 575 L330 500 L420 535 L520 430 L585 465 L660 390 L735 448 L820 415 L905 480 L1010 430 L1110 500 L1210 465 L1320 520 L1440 490 L1440 1080 L0 1080 Z" fill={`url(#${id}-lit)`} opacity=".8" />
        <path d="M230 750 C 360 700, 420 660, 520 620 S 700 520, 800 505 S 960 460, 1060 430" fill="none" stroke="#F3C9A6" strokeOpacity=".55" strokeWidth="2" strokeDasharray="2 9" strokeLinecap="round" />
        <g fill="#F7DCC3">
          <circle cx="520" cy="620" r="5" />
          <circle cx="800" cy="505" r="5" />
          <circle cx="1060" cy="430" r="6" />
        </g>
        <g fill="none" stroke="#F7DCC3" strokeOpacity=".35">
          <circle cx="520" cy="620" r="14" />
          <circle cx="800" cy="505" r="14" />
          <circle cx="1060" cy="430" r="18" />
        </g>
        <path d="M0 720 L140 660 L250 690 L380 620 L470 660 L600 600 L700 650 L840 610 L960 670 L1080 620 L1200 680 L1330 640 L1440 670 L1440 1080 L0 1080 Z" fill={`url(#${id}-mid)`} />
        <path d="M0 820 C 200 760, 360 800, 520 770 S 860 720, 1040 760 S 1300 800, 1440 760 L1440 1080 L0 1080 Z" fill={`url(#${id}-near)`} />
      </g>
      <rect width="1440" height="1080" fill={`url(#${id}-fade)`} />
    </svg>
  );
}
