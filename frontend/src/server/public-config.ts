// Server only. The deployment facts every page may know, with no secrets.
import { type PublicConfig, REPO_URL } from "@/lib/config";

import { deployment } from "./campaigns";
import { chain } from "./provider";

export function publicConfig(): PublicConfig {
  const setup = chain();
  let dep = null;
  try {
    dep = deployment();
  } catch {
    dep = null;
  }
  return {
    network: setup.network,
    settings: dep?.settings ?? null,
    trancheAddress: dep?.trancheAddress ?? null,
    policyId: dep?.policyId ?? null,
    scriptRef: dep?.scriptRef ?? null,
    keeper: Boolean(process.env.KEEPER_MNEMONIC?.trim() && process.env.CRON_SECRET?.trim()),
    online: setup.ok,
    repo: REPO_URL,
  };
}
