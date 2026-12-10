// The launch form's draft and the checks the validator will make, in words a
// creator can fix. Mirrors assertLaunchTerms in the off-chain library, which
// runs again before anything is signed.
import { parseAda } from "./view";

export const MIN_TRANCHE = 10_000_000n;
const DAY = 86_400_000;

export type DraftMilestone = { name: string; percent: string; date: string };
export type Draft = {
  title: string;
  summary: string;
  story: string;
  risks: string;
  link: string;
  reviewerName: string;
  reviewer: string;
  goal: string;
  closes: string;
  streamDays: string;
  milestones: DraftMilestone[];
};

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
  const days = Number(d.streamDays);
  if (!Number.isInteger(days) || days < 1 || days > 365) e.streamDays = "Choose between 1 and 365 days.";
  if (!d.reviewer.trim()) e.reviewer = "Name the wallet that will review each milestone.";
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
    else after = t;
    sum += Number.isFinite(bps) ? bps : 0;
    ms.push({ bps, deadline: t, name: m.name.trim() });
  });
  if (d.milestones.length > 0 && sum !== 10_000 && !e.milestones) e.milestones = `The shares add up to ${sum / 100}%. They must add up to 100%.`;

  if (Object.keys(e).length > 0) return { errors: e };
  return { errors: e, terms: { goal: goal!, deadline, streamMs: days * DAY, milestones: ms } };
}
