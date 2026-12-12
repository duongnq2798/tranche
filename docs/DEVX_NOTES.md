# Building on the Cardano dev stack: notes

These notes describe what it was like to build Tranche on the official tools, from the cardano-init scaffold to a live app on preprod. They list what got in the way, how we worked around it and what we would suggest to the maintainers. They also list what worked well. Every item happened during this build, and each one points to a file or commit where you can see it.

## The tools and their versions

| Tool | Version | What we used it for |
|---|---|---|
| cardano-init | 0.6.1, with `--contracts-library --devnet yaci` | The scaffold: the first commit, `ff59f1c` |
| ContractsLibrary | Aiken `v0.2.0`, `@contracts-library/meshjs` 0.2.0 | Settings, linear vesting, smart wallet |
| Aiken | 1.1.24 | The Tranche validator, with 109 tests |
| MeshJS | 2.0.1 | Every transaction, in the CLI, the tests and the browser |
| Yaci DevKit | 0.12 | The local devnet for the end-to-end test |
| Providers | Demeter (Blockfrost-compatible), Koios | Preprod reads, evaluation and submission |
| Next.js | 16.4.6 | The web app |

## What worked well

1. **The scaffold held up all the way to production.** One command gave us contracts, off-chain code, a web app and a devnet, wired to `just build` and `just test`. We kept its layout, Justfiles, blueprint and `.env` seam. The same structure serves the live site. Running `cardano-init 0.6.1 --contracts-library --devnet yaci` again later produced the same files as our first commit.
2. **ContractsLibrary did real work, unforked.**
   - Settings holds the protocol's fee and limits, with its propose, delay and apply flow.
   - Linear vesting streams every approved payout.
   - The smart wallet is the M-of-N review committee.

   The parts from `@contracts-library/meshjs` fed straight into Mesh's `TxBuilder`. Moving the Aiken library from v0.1.0 to v0.2.0 compiled with no changes.
3. **`CARDANO_INIT_REQUIRE_DEVNET=1`.** With it set, a skipped devnet fails the run. A fresh clone's `just test` then runs every layer, including a full campaign on the devnet.
4. **Aiken.** 109 tests, five of them property tests with `aiken-lang/fuzz` v3, many of them "must fail" cases. Traces let us confirm that each attack was stopped by the check we meant. Budgets were comfortable: a batch of 8 pledges uses 17.7% of the memory limit and 11.4% of the CPU limit.
5. **MeshJS in three places.**
   - The same transaction code runs in Node, in the CLI and in the browser.
   - Our parameterised script hashes matched the library's.
   - Reference scripts were simple to add. They cut a batch from 11.5 KB to 2.6 KB.
6. **Providers.**
   - Demeter's free Blockfrost-compatible port worked as a drop-in `BlockfrostProvider` URL.
   - Koios's public tier, with no key at all, handled reads, evaluation and submission. We ran a pledge, a cancel and a batch on preprod through it ([TESTING_REPORT.md](TESTING_REPORT.md)).
   - The Yaci provider's faucet made a seven-wallet devnet test easy to write.

## What got in the way

### cardano-init

**1. On Windows, `just test` passes without starting a chain.**
- **What happened:** Yaci DevKit has no Windows build. The scaffold's `devnet/scripts/devnet-test.sh` notes this. When `yaci-devkit` is missing, the script prints one line ("running the test without a devnet (it will skip)") and exits 0. The integration test also skips itself when `INDEXER_URL` is empty. So the run ends green without touching a chain.
- **Impact:** a newcomer on Windows believes the end-to-end test passed. We moved to Linux before kickoff.
- **Workaround:** Linux, plus `CARDANO_INIT_REQUIRE_DEVNET=1`.
- **Suggestion:**
  - print a clear "SKIPPED: no devnet" summary at the end of `just test`;
  - warn at scaffold time on Windows and point to WSL2;
  - make the variable the default when the project was created with `--devnet`.
- **Reported:** [cardano-init#174](https://github.com/input-output-hk/cardano-init/issues/174)

**2. The two library versions it pins disagree.**
- **What happened:** in `ff59f1c`, `on-chain/aiken.toml` pins `contracts-library-aiken` at `v0.1.0`, while `off-chain/package.json` pins `@contracts-library/meshjs` at `0.2.0`. The comment right above the Aiken pin says to bump them together, because the off-chain package ships the Settings validator the on-chain code reads.
- **Impact:** the on-chain code compiles against a different library version than the validators shipped on npm. That is the kind of mismatch that fails quietly, as a wrong hash or datum shape.
- **Workaround:** we bumped the Aiken pin to `v0.2.0` by hand.
- **Suggestion:** generate both pins from one version, and check in CI that they agree.
- **Reported:** [cardano-init#175](https://github.com/input-output-hk/cardano-init/issues/175)

**3. The network is fixed to preview.**
- **What happened:** the scaffold writes `CARDANO_NETWORK=preview` to `.env`, and the generated integration test hardcodes `"preview"`. `cardano-init --help` has no network option.
- **Workaround:** we found the references and set preprod ourselves.
- **Suggestion:** add a `--network` flag, and read the network from `.env` everywhere.
- **Reported:** [cardano-init#176](https://github.com/input-output-hk/cardano-init/issues/176)

**4. The Demeter URL uses the old domain.**
- **What happened:** the scaffold's `off-chain/src/node.ts` builds `…blockfrost-m1.demeter.run`. The Demeter console now issues `…blockfrost-m1.dmtr.host` endpoints, and those worked for us. On 12 December 2026 the old domain still answered too, so this is a naming mismatch for now, not a break.
- **Workaround:** we use `dmtr.host` in `off-chain/src/node.ts` and `frontend/src/server/provider.ts`.
- **Suggestion:** update the template. Accepting a full URL as well as a key would also help, and Blockfrost's shutdown makes this more urgent.

**5. The blueprint is not committed, but a hosted frontend needs it.**
- **What happened:** the generated `AGENTS.md` treats `blueprint/plutus.json` as a build artifact that only exists after an Aiken build. Vercel cannot run Aiken, so the hosted build had no blueprint.
- **Workaround:** we commit `blueprint/plutus.json`. The off-chain build inlines it.
- **Suggestion:** document the hosted-frontend case, or offer an option to commit the blueprint.

**6. Line endings and the committed `.env`.**
- **What happened:**
  - The scaffold ships no `.gitattributes`. Files edited on Windows came back with CRLF line endings, and the shell scripts and Justfiles need LF.
  - The scaffold also commits a root `.env`. `vercel link` then added `.env*` to `.gitignore`, which would have hidden it.
- **Workaround:** we added `.gitattributes` and removed the `.gitignore` line Vercel added.
- **Suggestion:** ship `.gitattributes` with `* text=auto eol=lf`.
- **Reported:** [cardano-init#177](https://github.com/input-output-hk/cardano-init/issues/177)

### ContractsLibrary

**7. Settings and vesting default to 1.5 ADA per output, which is too little for a real datum.**
- **What happened:** both modules use a fixed `DEFAULT_MIN_UTXO_LOVELACE = 1500000n` in `@contracts-library/meshjs` 0.2.0. Our Settings datum (an address and four fields) needs a little more. A pending proposal carries a second copy of the parameters. Our first full devnet run failed on its first step.
- **Impact:** one lost devnet run, about 7 minutes. Anyone with a non-trivial Settings datum hits it on the first launch.
- **Workaround:** `SETTINGS_MIN_LOVELACE = 5_000_000n` in `off-chain/src/settings.ts`.
- **Suggestion:** work out the minimum from the protocol parameters and the datum's size, including the pending copy.

**8. A few things we had to build by hand.**
- **No frozen Settings.** To freeze a committee's members, we gave its Settings a propose credential nobody can satisfy: a native script valid only before slot 0.
- **No helper for a permanent reference script.** We used the same always-expired script as the address. The output locks 39.36 ADA for an 8,927-byte script.
- **Smart wallet paths.** The smart wallet proves M-of-N only on its spend path. Our validator rejects the deposit path explicitly, and a test covers it (`committee_approve_fails_via_deposit_path`).
- **Suggestion:** a `frozen` Settings option, a `publishReferenceScript` helper, and a note in the smart wallet docs on which redeemer proves the threshold.

See [DESIGN.md](DESIGN.md) for the details.

### MeshJS

**9. `fetchProtocolParameters()` sends `null` for the epoch.**
- **What happened:** the browser reaches the chain only through our `/api/chain` proxy, so the provider key stays on the server. Mesh calls `fetchProtocolParameters()` with no epoch, which arrives as `[null]` in JSON. Our allowlist rejected it with `Not allowed: fetchProtocolParameters`. Every browser transaction failed before signing. We found it on preprod, after deploying.
- **Workaround:** `frontend/src/server/chain-allowlist.ts` treats `null` as "not given", and `chain-allowlist.test.ts` covers it.
- **Suggestion:** an official proxy provider (a client and server pair with an allowlist). Every app that keeps its key on the server has to build one, and the argument shapes are not documented.

**10. `KoiosProvider` with a custom URL always sends an auth header.**
- **What happened:** given a URL, the constructor sets `Authorization: Bearer …` even without a token, and its types do not accept a URL. So a custom Koios URL cannot use the keyless public tier.
- **Workaround:** keyless Koios uses the network-name constructor. A custom URL is used only with a token (`frontend/src/server/provider.ts`).
- **Suggestion:** omit the header when there is no token, and type the URL overload.

**11. Next.js needs webpack settings for Mesh's WebAssembly.**
- **What happened:** we enable `asyncWebAssembly` and list the Mesh and library packages as server externals in `frontend/next.config.ts`. We also run `next dev` and `next build` with `--webpack`. We did not test Turbopack.
- **Suggestion:** a tested recipe for current Next.js in the Mesh docs.

### Yaci DevKit

**12. Stopping the devnet is awkward, and its state lives outside the project.**
- **What happened:**
  - The npm CLI has no `down` command. Killing the wrapper leaves `yaci-cli` running, so the scaffold carries about 60 lines of process-tree cleanup ([bloxbean/yaci-devkit#220](https://github.com/bloxbean/yaci-devkit/issues/220)).
  - Data goes to `~/.yaci-cli`, and a stale pid file there could point at an unrelated process.
  - The ports are fixed: 3001, 8080, 10000 and 1337.
- **Impact:** we read the cleanup scripts carefully before running them on a shared server.
- **Suggestion:** a `down` command, a project-local data directory, and configurable ports.

**13. Slot timing on the devnet is a guess.**
- **What happened:** with no `/genesis` endpoint on Yaci Store, the scaffold assumes 1-second slots and works out the system start from the latest block. Validity ranges depend on this. We also use the latest block's time rather than the local clock for them (`chainTime()` in `off-chain/src/settings.ts`).
- **Suggestion:** serve `/genesis` from Yaci Store.

### Providers

**14. The indexer lags behind a submitted transaction.**
- **What happened:** during the preprod launch, the next step failed because the new Settings output was not yet visible through the API, though it was on chain. A rerun worked.
- **Suggestion:** a documented "wait for this output" helper between dependent transactions.

**15. Demeter refuses Python's default User-Agent.**
- **What happened:** `curl` worked against the endpoint. Python's `urllib` got `403 Forbidden` on the same URL.
- **Workaround:** our helper scripts send `User-Agent: curl/8`.
- **Suggestion:** document it, or allow it for authenticated keys.

**16. Blockfrost is closing.**
- **What happened:** Blockfrost's preprod shuts down on 30 December 2026, and mainnet on 31 January 2027. Tranche already runs on a Demeter key, and on Koios with no key, so nothing in the app changes. The setup instructions now list those two first.

## In one line

The stack took one developer from an empty folder to a tested, reviewed escrow running on preprod in three days. The items above are the small things that would make the next developer's three days smoother.
