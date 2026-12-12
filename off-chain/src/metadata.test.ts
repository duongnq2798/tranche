import { describe, expect, it } from "vitest";

import {
  campaignContentFromMetadata,
  campaignContentToMetadata,
  chunkText,
  cleanText,
  CONTENT_LIMITS,
  decisionNoteFromMetadata,
  decisionNoteToMetadata,
  joinText,
} from "./metadata.js";

const bytes = (s: string) => new TextEncoder().encode(s).length;

describe("campaign metadata", () => {
  it("keeps short text as one string", () => {
    expect(chunkText("Solar kits")).toBe("Solar kits");
  });

  it("splits long text into pieces of at most 64 bytes, never inside a character", () => {
    const text = "Đèn năng lượng mặt trời cho 40 trường làng — giai đoạn một, ".repeat(6);
    const pieces = chunkText(text);
    expect(Array.isArray(pieces)).toBe(true);
    for (const p of pieces as string[]) expect(bytes(p)).toBeLessThanOrEqual(64);
    expect(joinText(pieces)).toBe(text);
  });

  it("round-trips a campaign", () => {
    const content = {
      title: "Solar kits for 40 village schools",
      summary: "Panels, batteries and wiring, delivered in three steps.",
      story: "A".repeat(500),
      reviewerName: "Village Energy Fund",
      milestones: ["Panels bought", "10 schools lit", "All 40 lit"],
      cover: "solar",
    };
    const read = campaignContentFromMetadata(campaignContentToMetadata(content));
    expect(read).toMatchObject(content);
  });

  it("keeps a cover only when it is a short lowercase name", () => {
    const base = { kind: "campaign", title: "t" };
    expect(campaignContentFromMetadata({ ...base, cover: "rain-garden" })?.cover).toBe("rain-garden");
    expect(campaignContentFromMetadata({ ...base, cover: "https://tracker.example/pixel.png" })?.cover).toBeUndefined();
    expect(campaignContentFromMetadata({ ...base, cover: "Solar" })?.cover).toBeUndefined();
    expect(campaignContentFromMetadata({ ...base, cover: "a".repeat(25) })?.cover).toBeUndefined();
    expect(campaignContentFromMetadata(base)?.cover).toBeUndefined();
  });

  it("refuses a campaign without a title", () => {
    expect(() => campaignContentToMetadata({ title: "  ", summary: "x" })).toThrow();
  });

  it("reads nothing from another kind of entry or junk", () => {
    expect(campaignContentFromMetadata({ kind: "decision", title: "x" })).toBeUndefined();
    expect(campaignContentFromMetadata("hello")).toBeUndefined();
    expect(campaignContentFromMetadata([1, 2])).toBeUndefined();
    expect(campaignContentFromMetadata({ kind: "campaign", title: 7 })).toBeUndefined();
  });

  it("strips control and bidi characters and cuts overlong text", () => {
    expect(cleanText("a‮b\u0007c", 10)).toBe("abc");
    const long = campaignContentFromMetadata({ kind: "campaign", title: "t".repeat(500) });
    expect(Array.from(long!.title).length).toBe(CONTENT_LIMITS.title + 1);
  });

  it("round-trips a reviewer note", () => {
    const note = { note: "Receipts match the plan.", evidence: "drive.example/receipts" };
    expect(decisionNoteFromMetadata(decisionNoteToMetadata(note))).toEqual(note);
  });
});
