import { describe, expect, it } from "vitest";

import { coverFor, isCoverName } from "./covers";

const withContent = (title: string, cover?: string) => ({ content: { title, summary: "", cover } });

describe("coverFor", () => {
  it("uses the cover a project named", () => {
    expect(coverFor(withContent("Anything", "music"))).toBe("music");
  });

  it("ignores a name the app does not draw, and guesses from the title", () => {
    expect(coverFor(withContent("Community garden: raised beds and a rain tank", "spaceship"))).toBe("garden");
    expect(coverFor(withContent("Solar kits for 40 village schools"))).toBe("solar");
  });

  it("falls back to the milestone trail", () => {
    expect(coverFor(withContent("Preprod test: a project that delivers"))).toBe("trail");
    expect(coverFor({ content: null })).toBe("trail");
  });

  it("knows its own names only", () => {
    expect(isCoverName("solar")).toBe(true);
    expect(isCoverName("toString")).toBe(false);
    expect(isCoverName(undefined)).toBe(false);
  });
});
