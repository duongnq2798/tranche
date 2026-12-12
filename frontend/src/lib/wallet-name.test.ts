import { describe, expect, it } from "vitest";

import { walletName } from "./wallet-name";

describe("wallet names", () => {
  it("start with a capital, as the wallets spell themselves", () => {
    expect(walletName("lace")).toBe("Lace");
    expect(walletName("eternl")).toBe("Eternl");
  });

  it("keep a name that is already capitalised, and fall back to the id", () => {
    expect(walletName("GeroWallet")).toBe("GeroWallet");
    expect(walletName(undefined, "yoroi")).toBe("Yoroi");
    expect(walletName("  ", "nami")).toBe("Nami");
  });
});
