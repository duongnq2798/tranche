// Copies the Settings deployment the off-chain CLI wrote
// (off-chain/deployments/<network>.json) into src/generated/ so the server
// can read it after a build. A missing file is a valid state: the site then
// says the contracts are not deployed on this network yet.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(here, "..", "src", "generated");
mkdirSync(outDir, { recursive: true });

for (const network of ["preprod", "preview", "mainnet"]) {
  const from = resolve(here, "..", "..", "off-chain", "deployments", `${network}.json`);
  const to = resolve(outDir, `deployment.${network}.json`);
  if (existsSync(from)) {
    const j = JSON.parse(readFileSync(from, "utf8"));
    writeFileSync(to, JSON.stringify(j, null, 2) + "\n");
    console.log(`Deployment for ${network}: copied.`);
  } else {
    writeFileSync(to, "null\n");
  }
}
