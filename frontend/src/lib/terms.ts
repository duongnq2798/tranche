// The launch form's draft and the checks the validator will make, in words a
// creator can fix. Mirrors assertLaunchTerms in the off-chain library, which
// runs again before anything is signed.
import { parseAda } from "./view";

export const MIN_TRANCHE = 10_000_000n;
/** Same limit as MAX_MILESTONE_GAP_MS in the library: a review date within a year of the one before. */
export const MAX_MILESTONE_GAP_MS = 366 * 86_400_000;
/** Longest the form lets collection stay open. */
export const MAX_COLLECT_DAYS = 180;
const DAY = 86_400_000;

export type DraftMilestone = { name: string; percent: string; date: string };
export type Draft = {
  title: string;
  summary: string;
  story: string;
  risks: string;
  link: string;
  reviewerName: string;
  /** "wallet": one reviewer wallet; "committee": members who sign together. */
  reviewerKind: "wallet" | "committee";
  reviewer: string;
  /** Committee members' addresses (or payment key hashes). */
  members: string[];
  /** How many members must sign, as typed. */
  threshold: string;
  goal: string;
  closes: string;
  streamDays: string;
  milestones: DraftMilestone[];
};

export const MAX_MEMBERS = 7;

/** A Cardano address or a payment key hash, by its shape. The key is read from it at launch. */
export function looksLikeWallet(s: string): boolean {
  return /^[0-9a-fA-F]{56}$/.test(s) || /^addr(_test)?1[02-9ac-hj-np-z]{20,}$/.test(s);
}

export type Checked = {
  goal: bigint;
  deadline: number;
  streamMs: number;
  milestones: { bps: number; deadline: number; name: string }[];
};

/** End of the chosen day in UTC, as POSIX ms; NaN if not a date. */
export function endOfDay(date: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  return Date.parse(`${date}T23:59:59Z`);
}

/** Every problem with the draft, keyed by field; empty when it can launch. */
export function checkDraft(d: Draft, now: number, maxMilestones = 10): { errors: Record<string, string>; terms?: Checked } {
  const e: Record<string, string> = {};
  if (!d.title.trim()) e.title = "Give the project a title.";
  if (!d.summary.trim()) e.summary = "Say in one or two sentences what the money is for.";
  const goal = parseAda(d.goal);
  if (goal === null || goal <= 0n) e.goal = "Enter the goal in ADA.";
  const deadline = endOfDay(d.closes);
  if (Number.isNaN(deadline)) e.closes = "Pick the day collection closes.";
  else if (deadline <= now + DAY / 2) e.closes = "Collection must stay open for at least a day.";
  else if (deadline > now + MAX_COLLECT_DAYS * DAY) e.closes = `Collection can stay open for at most ${MAX_COLLECT_DAYS} days.`;
  const days = Number(d.streamDays);
  if (!Number.isInteger(days) || days < 1 || days > 365) e.streamDays = "Choose between 1 and 365 days.";
  if (d.reviewerKind === "committee") {
    const members = d.members.map((m) => m.trim());
    members.forEach((m, i) => {
      if (!m) e[`member${i}`] = "Paste this member’s wallet address, or remove the row.";
      else if (!looksLikeWallet(m)) e[`member${i}`] = "This is not a Cardano wallet address.";
      else if (members.indexOf(m) !== i) e[`member${i}`] = "This member is already listed.";
    });
    if (members.length < 2) e.members = "A committee needs at least two members.";
    else if (members.length > MAX_MEMBERS) e.members = `A committee can have at most ${MAX_MEMBERS} members.`;
    const t = Number(d.threshold);
    if (!Number.isInteger(t) || t < 2 || t > members.length) e.threshold = `Choose between 2 and ${Math.max(2, members.length)}.`;
  } else if (!d.reviewer.trim()) e.reviewer = "Name the wallet that will review each milestone.";
  else if (!looksLikeWallet(d.reviewer.trim())) e.reviewer = "This is not a Cardano wallet address.";
  if (d.milestones.length === 0) e.milestones = "Add at least one milestone.";
  if (d.milestones.length > maxMilestones) e.milestones = `At most ${maxMilestones} milestones are allowed.`;

  let sum = 0;
  let after = Number.isNaN(deadline) ? 0 : deadline;
  const ms: Checked["milestones"] = [];
  d.milestones.forEach((m, i) => {
    const pct = Number(m.percent);
    const bps = Math.round(pct * 100);
    if (!m.name.trim()) e[`m${i}.name`] = "Name this milestone.";
    if (!(pct > 0) || Math.abs(bps - pct * 100) > 1e-6) e[`m${i}.percent`] = "Use a share above 0, up to two decimals.";
    else if (goal !== null && goal * BigInt(bps) < MIN_TRANCHE * 10_000n) e[`m${i}.percent`] = "Each part must pay at least 10 ADA of the goal.";
    const t = endOfDay(m.date);
    if (Number.isNaN(t)) e[`m${i}.date`] = "Pick a review date.";
    else if (t <= after) e[`m${i}.date`] = i === 0 ? "Must be after collection closes." : "Must be after the previous milestone.";
    else if (t - after > MAX_MILESTONE_GAP_MS) e[`m${i}.date`] = i === 0 ? "Must be within a year of collection closing." : "Must be within a year of the previous milestone.";
    else after = t;
    sum += Number.isFinite(bps) ? bps : 0;
    ms.push({ bps, deadline: t, name: m.name.trim() });
  });
  if (d.milestones.length > 0 && sum !== 10_000 && !e.milestones) e.milestones = `The shares add up to ${sum / 100}%. They must add up to 100%.`;

  if (Object.keys(e).length > 0) return { errors: e };
  return { errors: e, terms: { goal: goal!, deadline, streamMs: days * DAY, milestones: ms } };
}
