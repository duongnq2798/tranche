import { describe, expect, it } from "vitest";

import { PROOF } from "./proof";

describe("home page proof cards", () => {
  it("link to the real preprod projects", () => {
    expect(PROOF.committee.href).toBe("/p/5e6f0844f0417df83081ba3f43fed5a85516194d6d212e6595df0002");
    expect(PROOF.refund.href).toBe("/p/d87e65447d3d67096572130609c0a2b8dcdb6755c4eb53abd10d0001");
    for (const f of Object.values(PROOF)) expect(f.href).toMatch(/^\/p\/[0-9a-f]{56,64}$/);
  });

  it("state the recorded amounts", () => {
    expect(PROOF.committee.title).toContain("2 of 3");
    expect(PROOF.committee.body).toContain("27.5 ADA");
    expect(PROOF.refund.body).toContain("18 and 42 ADA");
  });
});
