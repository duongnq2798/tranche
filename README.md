# Tranche

Milestone escrow for crowdfunding on Cardano. Backers pledge to a project; the money is locked by a smart contract and released to the creator one milestone at a time, only after a reviewer named at launch approves it. If the goal is missed, a milestone is rejected, or a review is late, every backer takes back their share of what was not paid.

- **Live app (preprod):** https://tranche-bay.vercel.app
- **Specification:** [spec/tranche.md](spec/tranche.md)
- **Docs:** [design](docs/DESIGN.md) · [security review](docs/SECURITY_REVIEW.md) · [testing report](docs/TESTING_REPORT.md) · [self-assessment](docs/SELF_ASSESSMENT.md) · [business model](docs/BUSINESS.md) · [pitch (PDF)](pitch/Tranche-pitch.pdf)
- **Built with:** Aiken, MeshJS and IOG's [contracts-library](https://github.com/input-output-hk/contracts-library) (Settings, linear vesting, smart wallet), scaffolded by [cardano-init](https://github.com/input-output-hk/cardano-init).

## Team

| Member | GitHub |
|---|---|
| Nguyễn Quốc Dương | [@duongnq2798](https://github.com/duongnq2798) |

## Deployed on preprod

Every value below can be checked on [preprod Cardanoscan](https://preprod.cardanoscan.io). The Tranche script is parameterised by the Settings instance, so these hashes belong to this deployment only (`off-chain/deployments/preprod.json`, built from `blueprint/plutus.json` with contracts-library 0.2.0).

| What | Value |
|---|---|
| Tranche validator (spend + mint), script hash and token policy id | `b14f8cea422e244d0ca58e0c9465993047bfc3fcda055d908b918d72` |
| Tranche script address (campaigns and pledge orders) | [`addr_test1wzc5lr82gghzgngv5k8qe9r9nycy007rlndq2hvs3wgc6us5y52ac`](https://preprod.cardanoscan.io/address/addr_test1wzc5lr82gghzgngv5k8qe9r9nycy007rlndq2hvs3wgc6us5y52ac) |
| Settings (contracts-library), NFT policy id | `280ffd428e39461a7754b7ccb7a11c4e59a2b6e3b07615566aa5734a` |
| Settings NFT token name | `73657474696e6773` ("settings") |
| Settings script address | [`addr_test1wq5qll2z3cu5vxnh2jmuedapr389ng4kuwc8v92kd2jhxjshqscv6`](https://preprod.cardanoscan.io/address/addr_test1wq5qll2z3cu5vxnh2jmuedapr389ng4kuwc8v92kd2jhxjshqscv6) |
| Settings launch transaction | [`7375843109951fe0c1c6d69dec8ae1174c0e55a600fd88516b15f0e293e13270`](https://preprod.cardanoscan.io/transaction/7375843109951fe0c1c6d69dec8ae1174c0e55a600fd88516b15f0e293e13270) |
| Settings admin key hash (proposes and applies changes, 1 h delay) | `4a7cf8a8d18c2a27e226640421c7e39de375dd027d1031ad77746414` |
| Linear vesting (contracts-library), script hash | `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1` |
| Linear vesting script address (released tranches stream from here) | [`addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq`](https://preprod.cardanoscan.io/address/addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq) |

Protocol parameters at launch: not paused, 1% fee on each released tranche, minimum pledge 5 ADA, at most 10 milestones.

A public test project runs on this deployment, so the flow can be tried with test ADA: campaign [`7375843109951fe0c1c6d69dec8ae1174c0e55a600fd88516b150001`](https://tranche-bay.vercel.app/p/7375843109951fe0c1c6d69dec8ae1174c0e55a600fd88516b150001), launched in transaction [`5ad84213…`](https://preprod.cardanoscan.io/transaction/5ad84213a265923f452d0330fcaf87d95f297015e58b193aed7ac45bada67587). Its reviewer is the creator's own wallet, which the project page states: it shows the mechanics, not independent review.

## Run the web app

```bash
cp frontend/.env.example frontend/.env.local   # add a Blockfrost, Demeter or Koios preprod key
just frontend                                  # http://localhost:3000
```

The key stays on the server; the browser reaches the chain only through the app's `/api/chain` proxy. Connect a CIP-30 wallet (Lace, Eternl, …) set to preprod.

## Architecture

```
tranche/
├── Justfile                    # Task orchestration
├── AGENTS.md                   # Guidance for AI coding agents (CLAUDE.md imports it)
├── on-chain/                   # Aiken
├── off-chain/                  # MeshJS (TypeScript)
├── devnet/                     # Yaci DevKit (TypeScript)
├── frontend/                   # Next.js web app (imports off-chain as a library)
├── blueprint/                  # CIP-57 Plutus blueprint (drop or build plutus.json here)
├── spec/                       # Protocol specification (plain Markdown)
├── docs/                       # Design, security review, testing report, business model
└── README.md
```

## Quick Start

```bash
just build    # Build all components (on-chain first, so the blueprint exists)
just test     # Build the blueprint, then run every component's tests in order
just clean    # Remove build artifacts
```

## Development

`build`, `test`, and `clean` run from the top level. Some components also expose a long-running `dev` — a watch mode, a local devnet, or a REPL. Not every component has one (it's optional), so check with `just -f <dir>/Justfile --list` and run it directly, e.g. `just -f <dir>/Justfile dev`.

When a component provisions a local devnet, its `dev` writes the connection details into `.env` and the off-chain component connects to it automatically; with no local devnet it falls back to Demeter's Blockfrost-compatible API (needs `DEMETER_API_KEY`). You never wire this by hand — it follows the presence of `INDEXER_URL` in `.env`.

## On-chain: Aiken

The `on-chain/` directory contains the smart contract logic written in Aiken.

```bash
just build-on-chain
just test-on-chain
```

## Off-chain: MeshJS

The `off-chain/` directory contains the transaction building and submission logic written in TypeScript.

```bash
just build-off-chain
just test-off-chain
```

## contracts-library (beta)

Tranche composes three contracts-library pieces. A **Settings** instance holds the protocol parameters (pause flag, fee, minimum pledge, milestone limit); launches and pledge batches read it, and while it is paused they fail. Every approved tranche is paid out through **linear vesting**. A **smart wallet** can act as an M-of-N reviewer committee. The Settings and vesting validators ship precompiled in `@contracts-library/meshjs`, so they are not in `blueprint/plutus.json`.

```bash
just -f off-chain/Justfile settings-init 3600000   # launch Settings; saves deployments/<network>.json
just -f off-chain/Justfile launch 100 60 4000,6000 30   # a campaign: goal, minutes, milestone shares, step
just -f off-chain/Justfile pledge <campaign-id> 10
just -f off-chain/Justfile campaign batch <campaign-id>
just -f off-chain/Justfile pause                   # launches and batches now fail
```

The library is pre-release and not audited: its behavior and script hashes may change between v0.x versions.

## Devnet: Yaci DevKit

The `devnet/` directory runs a local throwaway chain via Yaci DevKit. `just test-integration` spins it up, runs an integration smoke test, and tears it down; `just -f devnet/Justfile dev` starts a persistent devnet that off-chain components connect to automatically (via `.env`).

```bash
just test-integration
```

## Network

The active network is controlled by a single variable, `CARDANO_NETWORK` in [`.env`](.env), which every component reads at runtime. This project runs on **preprod**:

```bash
CARDANO_NETWORK=preprod
```

Public networks need a provider key: `DEMETER_API_KEY` for the off-chain CLI (in `off-chain/.env.local`), or any key listed in `frontend/.env.example` for the web app.
