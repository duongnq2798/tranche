// Library entry point. Re-exports the framework-agnostic core so the package
// can be imported from a backend or a frontend:
//
//   import { TrancheContract, ProtocolSettings } from "tranche-off-chain";
//
// Node-only helpers (building a wallet from environment variables, persisting
// the Settings deployment) live behind the "tranche-off-chain/node" subpath so
// they never reach a browser bundle.
export * from "./committee.js";
export * from "./contract.js";
export * from "./keeper.js";
export * from "./datum.js";
export * from "./metadata.js";
export * from "./settings.js";
export * from "./tranche.js";
