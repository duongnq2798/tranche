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
  reviewer: "addr_test1...",
  goal: "1000",
  closes: "2027-01-10",
  streamDays: "30",
  milestones: [
    { name: "Panels", percent: "30", date: "2027-02-01" },
    { name: "Ten schools", percent: "70", date: "2027-03-01" },
  ],
};

describe("checkDraft", () => {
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
});
