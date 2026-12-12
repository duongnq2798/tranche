// What the pages know about a campaign, as plain JSON-safe data, and the pure
// functions that turn it into the tranche bar and words. No Mesh import here:
// this module ships in the main bundle.
import type { CampaignContent, DecisionNote } from "tranche-off-chain";

export type ReviewerView =
  | { kind: "key"; hash: string }
  | { kind: "script"; hash: string }
  | { kind: "committee"; policy: string; tokenName: string };

/** What a reviewer has done on this deployment, read from the chain. */
export type ReviewerRecord = {
  /** Projects that named this reviewer, this one included. */
  projects: number;
  /** Of those, projects where the reviewer is the creator's own key. */
  selfReviewed: number;
  approved: number;
  rejected: number;
  /** Milestones whose review date passed without a decision. */
  late: number;
};

export type StatusView =
  | { kind: "fundraising" }
  | { kind: "active"; next: number }
  | { kind: "failed" }
  | { kind: "completed" };

export type CampaignView = {
  id: string;
  creatorAddress: string;
  creatorKey: string;
  reviewer: ReviewerView;
  /** What the campaign raises in. Every amount below counts in its smallest unit. */
  currency: CurrencyView;
  /** Amounts as decimal strings, in the smallest unit of `currency`. */
  goal: string;
  raised: string;
  released: string;
  pool: string;
  shares: string;
  deadline: number;
  streamMs: number;
  feeBps: number;
  milestones: { bps: number; deadline: number }[];
  status: StatusView;
  content: CampaignContent | null;
  /** Where the campaign UTxO sits now. */
  utxo: { txHash: string; outputIndex: number };
  /** The launch transaction, when known. */
  launchTx: string | null;
  /** Pledge orders waiting for the next round. */
  pending: { count: number; lovelace: string };
};

export type DecisionView = { txHash: string; note: DecisionNote };

export const LOVELACE = 1_000_000n;

/**
 * A campaign's currency for display: its Mesh unit ("lovelace" for ADA) and
 * ticker. ADA and the stablecoins Tranche offers all have 6 decimals.
 */
export type CurrencyView = { unit: string; ticker: string };

export const ADA_VIEW: CurrencyView = { unit: "lovelace", ticker: "ADA" };

/**
 * The ticker of a native token: its asset name as text, without a CIP-67
 * label prefix (USDM's name is the label 333 prefix then "USDM").
 */
export function tickerOf(assetNameHex: string): string {
  let hex = assetNameHex;
  if (/^0[0-9a-f]{6}0$/.test(hex.slice(0, 8)) && hex.length > 8) hex = hex.slice(8);
  const bytes = hex.match(/../g)?.map((b) => parseInt(b, 16)) ?? [];
  const text = String.fromCharCode(...bytes);
  return bytes.length > 0 && /^[\x21-\x7e]{1,16}$/.test(text) ? text : "tokens";
}

export function currencyView(c: { policyId: string; assetName: string }): CurrencyView {
  return c.policyId === "" ? ADA_VIEW : { unit: c.policyId + c.assetName, ticker: tickerOf(c.assetName) };
}

/** An amount in a campaign's own currency: "1,234.5 tUSDM". */
export function money(
  c: { currency?: CurrencyView },
  amount: string | bigint,
  opts: { unit?: boolean; digits?: number } = {},
): string {
  return ada(amount, { ...opts, ticker: (c.currency ?? ADA_VIEW).ticker });
}

/** "1,234.5 ADA" from lovelace (or from any 6-decimal amount, with `ticker`). */
export function ada(
  lovelace: string | bigint,
  opts: { unit?: boolean; digits?: number; ticker?: string } = {},
): string {
  const l = typeof lovelace === "bigint" ? lovelace : BigInt(lovelace || "0");
  const digits = opts.digits ?? 2;
  const neg = l < 0n;
  const abs = neg ? -l : l;
  const whole = abs / LOVELACE;
  const frac = Number(abs % LOVELACE) / 1e6;
  const scale = 10 ** digits;
  let w = whole;
  let f = Math.round(frac * scale);
  if (f >= scale) {
    w += 1n;
    f -= scale;
  }
  const wholeStr = w.toLocaleString("en-US");
  const fracStr = f > 0 ? "." + String(f).padStart(digits, "0").replace(/0+$/, "") : "";
  return `${neg ? "−" : ""}${wholeStr}${fracStr}${opts.unit === false ? "" : ` ${opts.ticker ?? "ADA"}`}`;
}

/** Lovelace from what a person typed ("100", "12.5", "1,000"); null if not a number. */
export function parseAda(text: string): bigint | null {
  const t = text.replace(/[,\s_]/g, "");
  if (!/^\d+(\.\d{0,6})?$/.test(t)) return null;
  const [w, f = ""] = t.split(".");
  return BigInt(w!) * LOVELACE + BigInt((f + "000000").slice(0, 6));
}

export type Phase =
  | "collecting" // fundraising, deadline ahead
  | "settling" // fundraising, deadline passed: anyone can finalize
  | "review" // active, the next milestone is waiting for its reviewer
  | "overdue" // active, the next milestone's deadline passed: anyone can fail it
  | "failed"
  | "completed";

export function phaseOf(c: CampaignView, now: number): Phase {
  switch (c.status.kind) {
    case "fundraising":
      return now > c.deadline ? "settling" : "collecting";
    case "active":
      return now > c.milestones[c.status.next]!.deadline ? "overdue" : "review";
    case "failed":
      return "failed";
    case "completed":
      return "completed";
  }
}

/** How many milestones have been approved, read from what was released. */
export function approvedCount(c: CampaignView): number {
  if (c.status.kind === "active") return c.status.next;
  if (c.status.kind === "completed") return c.milestones.length;
  if (c.status.kind === "fundraising") return 0;
  const raised = BigInt(c.raised);
  const released = BigInt(c.released);
  if (released === 0n) return 0;
  let cum = 0;
  let n = 0;
  for (const m of c.milestones) {
    cum += m.bps;
    if ((raised * BigInt(cum)) / 10_000n <= released) n++;
    else break;
  }
  return n;
}

export type SegState = "collecting" | "locked" | "next" | "paid" | "back";
export type Segment = { bps: number; state: SegState; fill: number };

/** The tranche bar: one slice per milestone, each in the state the data says. */
export function segmentsOf(c: CampaignView): Segment[] {
  const k = approvedCount(c);
  if (c.status.kind === "fundraising") {
    const goal = BigInt(c.goal);
    const raisedBps = goal > 0n ? Number((BigInt(c.raised) * 10_000n) / goal) : 0;
    let before = 0;
    return c.milestones.map((m) => {
      const fill = Math.max(0, Math.min(1, (raisedBps - before) / m.bps));
      before += m.bps;
      return { bps: m.bps, state: "collecting", fill };
    });
  }
  return c.milestones.map((m, i) => {
    if (i < k) return { bps: m.bps, state: "paid", fill: 1 };
    if (c.status.kind === "failed") return { bps: m.bps, state: "back", fill: 0 };
    if (c.status.kind === "active" && i === k) return { bps: m.bps, state: "next", fill: 1 };
    return { bps: m.bps, state: "locked", fill: 1 };
  });
}

/** Percent of the goal raised, 0..100+ (rounded down). */
export function percentRaised(c: CampaignView): number {
  const goal = BigInt(c.goal);
  return goal > 0n ? Number((BigInt(c.raised) * 100n) / goal) : 0;
}

/** What a pledge of `amount` pays at each milestone, as the validator splits it. */
export function splitPledge(c: Pick<CampaignView, "milestones">, amount: bigint): bigint[] {
  let before = 0n;
  let cum = 0;
  return c.milestones.map((m) => {
    cum += m.bps;
    const upTo = (amount * BigInt(cum)) / 10_000n;
    const part = upTo - before;
    before = upTo;
    return part;
  });
}

/** What burning `shares` of a failed campaign pays, as the validator computes it. */
export function refundOf(c: CampaignView, shares: bigint): bigint {
  const total = BigInt(c.shares);
  if (shares <= 0n || total === 0n) return 0n;
  return shares >= total ? BigInt(c.pool) : (BigInt(c.pool) * shares) / total;
}

/** A milestone's name: from the launch content, else "Milestone n". */
export function milestoneName(c: CampaignView, i: number): string {
  return c.content?.milestones?.[i] || `Milestone ${i + 1}`;
}

export function titleOf(c: CampaignView): string {
  return c.content?.title || `Project ${c.id.slice(0, 8)}`;
}

const DAY = 86_400_000;

/** "in 9 days", "in 5 hours", "2 days ago". */
export function relTime(t: number, now: number): string {
  const d = t - now;
  const abs = Math.abs(d);
  const [n, unit] =
    abs >= 2 * DAY ? [Math.round(abs / DAY), "day"] : abs >= 2 * 3_600_000 ? [Math.round(abs / 3_600_000), "hour"] : [Math.max(1, Math.round(abs / 60_000)), "minute"];
  const s = `${n} ${unit}${n === 1 ? "" : "s"}`;
  return d >= 0 ? `in ${s}` : `${s} ago`;
}

export function dateOf(t: number): string {
  return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export const PHASE_LABEL: Record<Phase, string> = {
  collecting: "Collecting",
  settling: "Collection closed",
  review: "Waiting for review",
  overdue: "Review overdue",
  failed: "Returning money",
  completed: "All paid out",
};

export const PHASE_TONE: Record<Phase, "" | "live" | "paid" | "back"> = {
  collecting: "live",
  settling: "",
  review: "",
  overdue: "back",
  failed: "back",
  completed: "paid",
};

/**
 * True when the creator reviews their own milestones. The contract allows it;
 * such a campaign protects backers only against a missed goal or a late review.
 */
export function selfReviewed(c: Pick<CampaignView, "creatorKey" | "reviewer">): boolean {
  return c.reviewer.kind !== "committee" && c.reviewer.hash === c.creatorKey;
}

/** A stream length in words: "30 days", "1 day", "6 hours", "3 minutes". */
export function durationOf(ms: number): string {
  const unit = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  if (ms >= 86_400_000) return unit(Math.round(ms / 86_400_000), "day");
  if (ms >= 3_600_000) return unit(Math.round(ms / 3_600_000), "hour");
  return unit(Math.max(1, Math.round(ms / 60_000)), "minute");
}
