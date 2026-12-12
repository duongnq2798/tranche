// The worked example on the landing page. It is labelled "Example" wherever
// it shows; live projects come from the chain on /explore.
import type { CampaignView } from "./view";

const DAY = 86_400_000;
const T0 = Date.UTC(2027, 0, 9);

export const EXAMPLE: CampaignView = {
  id: "example",
  creatorAddress: "",
  creatorKey: "",
  reviewer: { kind: "key", hash: "" },
  currency: { unit: "lovelace", ticker: "ADA" },
  goal: "10000000000",
  raised: "6200000000",
  released: "0",
  pool: "6200000000",
  shares: "6200000000",
  deadline: T0,
  streamMs: 30 * DAY,
  feeBps: 100,
  milestones: [
    { bps: 3000, deadline: T0 + 23 * DAY },
    { bps: 3000, deadline: T0 + 65 * DAY },
    { bps: 4000, deadline: T0 + 112 * DAY },
  ],
  status: { kind: "fundraising" },
  content: {
    title: "Solar kits for 40 village schools",
    summary: "Panels, batteries and lights for 40 rural schools, installed in three stages.",
    reviewerName: "Village Energy Fund",
    milestones: ["Panels bought", "10 schools lit", "All 40 lit"],
  },
  utxo: { txHash: "", outputIndex: 0 },
  launchTx: null,
  pending: { count: 0, lovelace: "0" },
};

export const EXAMPLE_CREATOR = "Lumen Co-op";
