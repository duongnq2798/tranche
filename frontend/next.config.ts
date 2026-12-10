import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { NextConfig } from "next";

const here = dirname(fileURLToPath(import.meta.url));

const config: NextConfig = {
  reactStrictMode: true,
  // The off-chain library lives beside this app (file:../off-chain): trace
  // server files from the repository root so a deploy carries it.
  outputFileTracingRoot: join(here, ".."),
  // Server code reads the chain with the off-chain package; let Node load it
  // (and its wasm) natively instead of bundling it.
  serverExternalPackages: [
    "tranche-off-chain",
    "@meshsdk/core",
    "@meshsdk/core-cst",
    "@contracts-library/meshjs",
  ],
  webpack(cfg) {
    // Mesh's serialisation libraries ship WebAssembly.
    cfg.experiments = { ...cfg.experiments, asyncWebAssembly: true, layers: true };
    return cfg;
  },
};

export default config;
