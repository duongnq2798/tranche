import { describe, expect, it } from "vitest";

import { checkDraft, type Draft } from "./terms";

const now = Date.parse("2027-01-01T00:00:00Z");
const good: Draft = {
  title: "Solar kits",
  summary: "Lights for schools.",
  story: "",
  risks: "",
  link: "",
  reviewerName: "",
  reviewerKind: "wallet",
  reviewer: "addr_test1qp98e79g6xxz5flzyejqggw8uww7xawaqf73qvddwa6xg9plmufn7ka57v0w0d2gqfcn6waks9z9udpcu6s8f622dmtqlf4v0x",
  members: [],
  threshold: "2",
  goal: "1000",
  closes: "2027-01-10",
  streamDays: "30",
  milestones: [
    { name: "Panels", percent: "30", date: "2027-02-01" },
    { name: "Ten schools", percent: "70", date: "2027-03-01" },
  ],
};

describe("checkDraft", () => {
  it("checks a committee: members, duplicates and the number of signatures", () => {
    const A = "a1".repeat(28);
    const B = "b2".repeat(28);
    const committee = { ...good, reviewerKind: "committee" as const, reviewer: "" };
    expect(checkDraft({ ...committee, members: [A, B], threshold: "2" }, now).errors).toEqual({});
    expect(checkDraft({ ...committee, members: [A], threshold: "2" }, now).errors.members).toMatch(/two members/);
    expect(checkDraft({ ...committee, members: [A, A], threshold: "2" }, now).errors.member1).toMatch(/already/);
    expect(checkDraft({ ...committee, members: [A, "hello"], threshold: "2" }, now).errors.member1).toMatch(/not a Cardano/);
    expect(checkDraft({ ...committee, members: [A, B], threshold: "3" }, now).errors.threshold).toMatch(/between 2 and 2/);
    expect(checkDraft({ ...committee, members: [A, B], threshold: "1" }, now).errors.threshold).toBeTruthy();
  });

  it("accepts a good draft and converts it to terms", () => {
    const { errors, terms } = checkDraft(good, now);
    expect(errors).toEqual({});
    expect(terms!.goal).toBe(1_000_000_000n);
    expect(terms!.milestones.map((m) => m.bps)).toEqual([3000, 7000]);
    expect(terms!.deadline).toBe(Date.parse("2027-01-10T23:59:59Z"));
  });

  it("asks for shares that add up to 100%", () => {
    const d = { ...good, milestones: [{ ...good.milestones[0]!, percent: "30" }, { ...good.milestones[1]!, percent: "60" }] };
    expect(checkDraft(d, now).errors.milestones).toMatch(/90%/);
  });

  it("refuses review dates out of order", () => {
    const d = { ...good, milestones: [good.milestones[1]!, { ...good.milestones[0]!, percent: "30" }] };
    d.milestones[0] = { ...d.milestones[0]!, percent: "70" };
    expect(checkDraft(d, now).errors["m1.date"]).toMatch(/previous/);
  });

  it("refuses a part below 10 ADA, like the validator", () => {
    const d = { ...good, goal: "20" };
    expect(checkDraft(d, now).errors["m0.percent"]).toMatch(/10 ADA/);
  });

  it("refuses a closing day in the past", () => {
    expect(checkDraft({ ...good, closes: "2026-12-01" }, now).errors.closes).toBeTruthy();
  });

  it("refuses dates so far off that an absent reviewer would hold the money for years", () => {
    expect(checkDraft({ ...good, closes: "2027-12-01" }, now).errors.closes).toMatch(/at most 180 days/);
    const far = { ...good, milestones: [good.milestones[0]!, { ...good.milestones[1]!, date: "2028-06-01" }] };
    expect(checkDraft(far, now).errors["m1.date"]).toMatch(/within a year/);
  });
});
