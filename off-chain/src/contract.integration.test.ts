import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import {
  type BuiltTx,
  ForgeScript,
  MeshTxBuilder,
  MeshWallet,
  type NetworkInput,
  resolveScriptHash,
  stringToHex,
  YaciProvider,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { Committee, launchCommittee } from "./committee.js";
import { hasBundledBlueprint, type SettingsRef } from "./contract.js";
import { keeperTasks, runKeeper } from "./keeper.js";
import { resolveNetwork, waitForTx, waitUntil } from "./node.js";
import { launchSettings, ProtocolSettings } from "./settings.js";
import { TrancheContract } from "./tranche.js";

// End-to-end test against a real local devnet (Yaci DevKit). Five wallets play
// the roles of spec/tranche.md: the protocol admin (who also receives the fee),
// a creator, a reviewer and two backers. Two campaigns run side by side:
//
//   A  succeeds: pledges are batched, fundraising is finalized, both milestones
//      are approved, the creator claims the streamed tranche, and closes it.
//   B  fails: milestone 1 is approved, milestone 2 is rejected, the protocol
//      is paused, and both backers still get their pro-rata refunds.
//   C  is reviewed by a 2-of-3 committee: one milestone approved, one rejected.
//   D  raises a test dollar token instead of ADA: pledges, batch, approval
//      (the stream and the fee are paid in the token), claim, rejection and
//      refunds all move the token.
//
// It is gated so it runs ONLY when a devnet is available (INDEXER_URL) and the
// on-chain blueprint has been built; otherwise it skips, so `just test` stays
// green with no devnet. CARDANO_INIT_REQUIRE_DEVNET turns that skip into a
// failure once a devnet is live.

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}

const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = indexerUrl !== "" && hasBundledBlueprint();
const requireDevnet = (process.env.CARDANO_INIT_REQUIRE_DEVNET ?? "").trim() !== "";

if (requireDevnet && indexerUrl !== "" && !hasBundledBlueprint()) {
  describe("Tranche on a Yaci devnet", () => {
    it("must run under CARDANO_INIT_REQUIRE_DEVNET (devnet is live)", () => {
      throw new Error("Devnet is live but no bundled blueprint: build the on-chain component first.");
    });
  });
}

const ADA = 1_000_000n;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function poll<T>(fn: () => Promise<T>, ok: (v: T) => boolean, tries = 60, ms = 1000): Promise<T> {
  let last!: T;
  for (let i = 0; i < tries; i++) {
    last = await fn();
    if (ok(last)) return last;
    await wait(ms);
  }
  throw new Error("timed out waiting for the devnet to reach the expected state");
}

type Actor = { wallet: MeshWallet; address: string; tranche: TrancheContract };

(canRun ? describe : describe.skip)("Tranche on a Yaci devnet", () => {
  it("runs a campaign to completion and refunds a failed one", async () => {
    const provider = new YaciProvider(indexerUrl, adminUrl);

    async function newWallet(): Promise<{ wallet: MeshWallet; address: string }> {
      const brewed = MeshWallet.brew();
      const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
      const wallet = new MeshWallet({
        networkId: 0,
        fetcher: provider,
        submitter: provider,
        key: { type: "mnemonic", words },
      });
      await wallet.init();
      const address = await wallet.getChangeAddress();
      // A small UTxO usable as collateral, and one to spend (topup is in ADA).
      await provider.addressTopup(address, "10");
      await provider.addressTopup(address, "1000");
      await poll(() => provider.fetchAddressUTxOs(address), (u) => u.length >= 2);
      return { wallet, address };
    }

    /** Build, sign and submit; must fail somewhere (build, evaluation, or the ledger). */
    const refused = (built: Promise<BuiltTx>, address: string) =>
      expect(built.then((tx) => run(tx, address))).rejects.toThrow();

    /** Sign with the builder's wallet, submit, wait until `address` sees it. */
    async function run(built: BuiltTx, address: string): Promise<string> {
      await built.sign();
      await built.submit();
      await waitForTx(provider, built.txHash, address);
      return built.txHash;
    }

    const tokenAt = async (address: string, unit: string) =>
      (await provider.fetchAddressUTxOs(address))
        .flatMap((u) => u.output.amount)
        .filter((a) => a.unit === unit)
        .reduce((sum, a) => sum + BigInt(a.quantity), 0n);

    const lovelaceAt = async (address: string) =>
      (await provider.fetchAddressUTxOs(address))
        .flatMap((u) => u.output.amount)
        .filter((a) => a.unit === "lovelace")
        .reduce((sum, a) => sum + BigInt(a.quantity), 0n);

    // ---------------------------------------------------- wallets, settings
    const admin = await newWallet();
    const network: NetworkInput = await resolveNetwork(
      {
        network: "preview",
        networkId: 0,
        provider: { kind: "yaci", url: indexerUrl, adminUrl },
        mnemonic: [],
      },
      provider,
    );
    const launched = await launchSettings({
      provider,
      wallet: admin.wallet,
      network,
      applyDelay: 0,
      params: { feeBps: 100, minPledge: 5n * ADA, maxMilestones: 5 },
    });
    await run(launched.built, admin.address);
    const settings = new ProtocolSettings({
      provider,
      wallet: admin.wallet,
      network,
      deployment: launched.deployment,
    });
    const ref: SettingsRef = settings.ref;
    expect((await settings.read()).params).toMatchObject({ paused: false, feeBps: 100 });

    // Publish the Tranche script once as a reference script; every actor below
    // reads it from there instead of carrying it in each transaction.
    const publisher = new TrancheContract({ provider, network, wallet: admin.wallet, settings: ref });
    const published = await publisher.publishScript();
    await run(published.built, admin.address);
    const scriptRef = published.scriptRef;
    const [vault] = await provider.fetchUTxOs(scriptRef.txHash, scriptRef.outputIndex);
    expect(vault?.output.address).toBe(publisher.scriptVaultAddress);
    expect(vault?.output.scriptHash).toBe(publisher.policyId);

    const actor = async (): Promise<Actor> => {
      const w = await newWallet();
      return { ...w, tranche: new TrancheContract({ provider, network, wallet: w.wallet, settings: ref, scriptRef }) };
    };
    const creator = await actor();
    const reviewer = await actor();
    const alice = await actor();
    const bob = await actor();
    const reviewerKey = (await reviewer.tranche.walletKey()).keyHash;
    const creatorKey = (await creator.tranche.walletKey()).keyHash;

    // A 2-of-3 review committee (contracts-library smart wallet): the reviewer
    // sets it up, with two more members.
    const member2 = await actor();
    const member3 = await actor();
    const m2Key = (await member2.tranche.walletKey()).keyHash;
    const m3Key = (await member3.tranche.walletKey()).keyHash;
    const launchedCommittee = await launchCommittee({
      provider,
      network,
      wallet: reviewer.wallet,
      members: [reviewerKey, m2Key, m3Key],
      threshold: 2,
    });
    await run(launchedCommittee.built, reviewer.address);
    const committee = new Committee({ provider, network, deployment: launchedCommittee.deployment });
    const walletBefore = (await committee.walletUtxo()).output.amount;

    /** A committee decision, signed by `signers` (the first one pays). */
    async function byCommittee(build: Promise<BuiltTx>, signers: Actor[]): Promise<string> {
      const built = await build;
      await built.sign({ signers: signers.map((a) => a.wallet) });
      await built.submit();
      await waitForTx(provider, built.txHash, signers[0]!.address);
      return built.txHash;
    }

    // A test dollar (6 decimals) for campaign D: the creator mints 1,000 with
    // a one-signature native script and hands 100 to each backer.
    const USD = 1_000_000n;
    const forge = ForgeScript.withOneSignature(creator.address);
    const usdCurrency = { policyId: resolveScriptHash(forge), assetName: stringToHex("tUSD") };
    const usdUnit = usdCurrency.policyId + usdCurrency.assetName;
    {
      const mintTx = await new MeshTxBuilder({ fetcher: provider, submitter: provider })
        .mint(String(1_000n * USD), usdCurrency.policyId, usdCurrency.assetName)
        .mintingScript(forge)
        .txOut(alice.address, [
          { unit: "lovelace", quantity: "2000000" },
          { unit: usdUnit, quantity: String(100n * USD) },
        ])
        .txOut(bob.address, [
          { unit: "lovelace", quantity: "2000000" },
          { unit: usdUnit, quantity: String(100n * USD) },
        ])
        .changeAddress(creator.address)
        .selectUtxosFrom(await provider.fetchAddressUTxOs(creator.address))
        .complete();
      const hash = await creator.wallet.submitTx(await creator.wallet.signTx(mintTx));
      await waitForTx(provider, hash, bob.address);
    }
    expect(await tokenAt(alice.address, usdUnit)).toBe(100n * USD);

    // ---------------------------------------------------------- launch A, B
    const now = await creator.tranche.now();
    const deadline = now + 120_000;
    const m1 = deadline + 120_000;
    const m2 = deadline + 240_000;
    const terms = {
      goal: 100n * ADA,
      deadline,
      milestones: [
        { bps: 4_000, deadline: m1 },
        { bps: 6_000, deadline: m2 },
      ],
      streamMs: 15_000,
      reviewer: { kind: "authorizer", credential: { kind: "key", hash: reviewerKey } } as const,
    };
    const a = await creator.tranche.launch({
      ...terms,
      content: { title: "Devnet campaign", summary: "Launched by the e2e test.", milestones: ["One", "Two"] },
    });
    await run(a.built, creator.address);
    const b = await creator.tranche.launch(terms);
    await run(b.built, creator.address);
    // C is reviewed by the committee: 30 ADA goal, 40% / 60%.
    const c = await creator.tranche.launch({ ...terms, goal: 30n * ADA, reviewer: committee.reviewer });
    await run(c.built, creator.address);
    // D raises 100 test dollars, with the same milestones and reviewer as A.
    const d = await creator.tranche.launch({ ...terms, goal: 100n * USD, currency: usdCurrency });
    await run(d.built, creator.address);
    expect((await creator.tranche.getCampaign(d.campaignId)).datum.currency).toEqual(usdCurrency);
    expect(a.campaignId).not.toBe(b.campaignId);
    expect((await creator.tranche.getCampaign(a.campaignId)).datum.status.kind).toBe("fundraising");

    // ------------------------------------------------- pledges and batches
    await run(await alice.tranche.pledge(a.campaignId, 60n * ADA), alice.address);
    await run(await bob.tranche.pledge(a.campaignId, 50n * ADA), bob.address);
    await run(await alice.tranche.pledge(b.campaignId, 30n * ADA), alice.address);
    await run(await bob.tranche.pledge(b.campaignId, 70n * ADA), bob.address);
    await run(await alice.tranche.pledge(c.campaignId, 30n * ADA), alice.address);
    // D's pledges hold the token, with only the deposit in ADA.
    await run(await alice.tranche.pledge(d.campaignId, 60n * USD), alice.address);
    await run(await bob.tranche.pledge(d.campaignId, 50n * USD), bob.address);
    expect(await tokenAt(alice.address, usdUnit)).toBe(40n * USD);

    // A pledge order can be taken back until it is batched.
    await run(await alice.tranche.pledge(a.campaignId, 10n * ADA), alice.address);
    const extra = (await alice.tranche.listPledges(a.campaignId)).find(
      (o) => o.datum.amount === 10n * ADA,
    )!;
    // Bob cannot cancel Alice's order; Alice can.
    await refused(bob.tranche.cancelPledge(extra), bob.address);
    await run(await alice.tranche.cancelPledge(extra), alice.address);

    // Anyone batches: here Bob folds both orders of each campaign in.
    const batchA = await bob.tranche.batch(a.campaignId);
    // The 8.9 KB script is read from the reference output, not carried.
    expect(batchA.tx.length / 2).toBeLessThan(4_000);
    await run(batchA, bob.address);
    await run(await bob.tranche.batch(b.campaignId), bob.address);
    await run(await bob.tranche.batch(c.campaignId), bob.address);
    await run(await bob.tranche.batch(d.campaignId), bob.address);
    expect((await creator.tranche.getCampaign(d.campaignId)).datum).toMatchObject({
      raised: 110n * USD,
      pool: 110n * USD,
      shares: 110n * USD,
    });
    const campaignD = (await creator.tranche.getCampaign(d.campaignId)).utxo;
    expect(campaignD.output.amount.find((x) => x.unit === usdUnit)?.quantity).toBe(String(110n * USD));
    expect(await alice.tranche.listPledges()).toHaveLength(0);
    expect(await alice.tranche.shareBalance(a.campaignId)).toBe(60n * ADA);
    expect(await bob.tranche.shareBalance(a.campaignId)).toBe(50n * ADA);
    const fundedA = (await creator.tranche.getCampaign(a.campaignId)).datum;
    expect(fundedA).toMatchObject({ raised: 110n * ADA, pool: 110n * ADA, shares: 110n * ADA });

    // ------------------------------------------------------------- finalize
    await expect(creator.tranche.finalize(a.campaignId)).rejects.toThrow(/still open/);
    await waitUntil(provider, deadline + 7_000);
    // The keeper finalizes all four, one transaction a round, with no other
    // work invented: no batch is due and no review is late.
    for (let round = 0; round < 4; round++) {
      const sent = (await runKeeper(bob.tranche, { margin: 5_000 })).filter((r) => r.txHash);
      expect(sent.map((r) => r.task.kind)).toEqual(["finalize"]);
      await waitForTx(provider, sent[0]!.txHash!, bob.address);
    }
    expect(await keeperTasks(bob.tranche, 5_000)).toEqual([]);
    expect((await creator.tranche.getCampaign(a.campaignId)).datum.status).toEqual({
      kind: "active",
      next: 0,
    });

    // ------------------------------------------------- A: approve, claim
    // Only the reviewer can approve: the creator cannot sign in its place.
    await refused(creator.tranche.approve(a.campaignId), creator.address);
    const feeBefore = await lovelaceAt(admin.address);
    await run(
      await reviewer.tranche.approve(a.campaignId, undefined, { note: "Milestone one checked." }),
      reviewer.address,
    );
    // 40% of 110 ADA = 44 ADA; 1% fee (0.44 ADA, paid as the 1 ADA min-UTxO).
    const afterM1 = (await creator.tranche.getCampaign(a.campaignId)).datum;
    expect(afterM1).toMatchObject({ released: 44n * ADA, pool: 66n * ADA, status: { kind: "active", next: 1 } });
    expect((await lovelaceAt(admin.address)) - feeBefore).toBeGreaterThanOrEqual(440_000n);
    // B's first milestone goes through too, before its deadline.
    await run(await reviewer.tranche.approve(b.campaignId), reviewer.address);
    const streams = await creator.tranche.listVestings(creatorKey);
    expect(streams.map((s) => s.datum.vesting[0]!.total).sort()).toEqual(
      [44n * ADA - 440_000n, 40n * ADA - 400_000n].sort(),
    );

    // D's first milestone: 40% of 110 dollars streams in dollars, and the 1%
    // fee is paid in dollars too.
    const feeUsdBefore = await tokenAt(admin.address, usdUnit);
    await run(await reviewer.tranche.approve(d.campaignId), reviewer.address);
    expect((await creator.tranche.getCampaign(d.campaignId)).datum).toMatchObject({
      released: 44n * USD,
      pool: 66n * USD,
      status: { kind: "active", next: 1 },
    });
    expect((await tokenAt(admin.address, usdUnit)) - feeUsdBefore).toBe(440_000n);
    const usdStream = (await creator.tranche.listVestings(creatorKey)).find(
      (s) => s.datum.vesting[0]!.policyId === usdCurrency.policyId,
    )!;
    expect(usdStream.datum.vesting[0]!.total).toBe(44n * USD - 440_000n);

    // The tranches stream for 15 s; claim them in full once they have.
    const stream = streams.find((s) => s.datum.vesting[0]!.total === 44n * ADA - 440_000n)!;
    await waitUntil(provider, Math.max(stream.datum.endTime, usdStream.datum.endTime) + 1_000);
    const creatorBefore = await lovelaceAt(creator.address);
    await run(await creator.tranche.claim(stream), creator.address);
    expect((await lovelaceAt(creator.address)) - creatorBefore).toBeGreaterThan(43n * ADA);
    const usdBefore = await tokenAt(creator.address, usdUnit);
    await run(await creator.tranche.claim(usdStream), creator.address);
    expect((await tokenAt(creator.address, usdUnit)) - usdBefore).toBe(44n * USD - 440_000n);

    await run(await reviewer.tranche.approve(a.campaignId), reviewer.address);
    const doneA = (await creator.tranche.getCampaign(a.campaignId)).datum;
    expect(doneA).toMatchObject({ released: 110n * ADA, pool: 0n, status: { kind: "completed" } });
    await run(await creator.tranche.close(a.campaignId), creator.address);
    expect(await creator.tranche.findCampaign(a.campaignId)).toBeUndefined();

    // ------------------------------------------- C: committee decisions
    // One member is not enough, and the reviewer's own key alone does not count.
    await expect(committee.voteParts([m2Key])).rejects.toThrow(/needs 2 of its 3 members/);
    await expect(reviewer.tranche.approve(c.campaignId)).rejects.toThrow(/committee/);
    // Two members approve milestone 1; member 2 builds and pays.
    await byCommittee(
      member2.tranche.approve(c.campaignId, await committee.voteParts([m2Key, reviewerKey]), {
        note: "Two of three committee members checked it.",
      }),
      [member2, reviewer],
    );
    expect((await creator.tranche.getCampaign(c.campaignId)).datum).toMatchObject({
      released: 12n * ADA,
      pool: 18n * ADA,
      status: { kind: "active", next: 1 },
    });
    // A different pair rejects milestone 2 before its review date.
    await byCommittee(member3.tranche.reject(c.campaignId, await committee.voteParts([m3Key, m2Key])), [member3, member2]);
    expect((await creator.tranche.getCampaign(c.campaignId)).datum).toMatchObject({
      released: 12n * ADA,
      pool: 18n * ADA,
      status: { kind: "failed" },
    });
    // Voting cost the committee's wallet nothing: it holds exactly what it did.
    expect((await committee.walletUtxo()).output.amount).toEqual(walletBefore);

    // ------------------------------------------------- B: reject, refund
    await refused(alice.tranche.reject(b.campaignId), alice.address);
    await run(await reviewer.tranche.reject(b.campaignId), reviewer.address);
    const failedB = (await creator.tranche.getCampaign(b.campaignId)).datum;
    expect(failedB).toMatchObject({ released: 40n * ADA, pool: 60n * ADA, status: { kind: "failed" } });
    await refused(creator.tranche.close(b.campaignId), creator.address);

    // Pausing the protocol never locks funds: refunds still go through.
    const proposal = await settings.proposePaused(true);
    await run(proposal.built, admin.address);
    await waitUntil(provider, proposal.applyAfter);
    await run(await settings.apply(), admin.address);
    expect((await settings.read()).params.paused).toBe(true);

    const aliceRefund = await alice.tranche.refund(b.campaignId);
    expect(aliceRefund.payout).toBe(18n * ADA); // 60 ADA left × 30 / 100 shares
    await run(aliceRefund.built, alice.address);
    const bobRefund = await bob.tranche.refund(b.campaignId);
    expect(bobRefund.payout).toBe(42n * ADA); // the last holder takes the rest
    await run(bobRefund.built, bob.address);
    expect(await bob.tranche.shareBalance(b.campaignId)).toBe(0n);
    expect((await creator.tranche.getCampaign(b.campaignId)).datum).toMatchObject({ pool: 0n, shares: 0n });

    await run(await creator.tranche.close(b.campaignId), creator.address);

    const aliceRefundC = await alice.tranche.refund(c.campaignId);
    expect(aliceRefundC.payout).toBe(18n * ADA); // the sole backer takes the rest
    await run(aliceRefundC.built, alice.address);
    await run(await creator.tranche.close(c.campaignId), creator.address);

    // ------------------------------------------- D: reject, refund in dollars
    await run(await reviewer.tranche.reject(d.campaignId), reviewer.address);
    const aliceUsd = await tokenAt(alice.address, usdUnit);
    const aliceRefundD = await alice.tranche.refund(d.campaignId);
    expect(aliceRefundD.payout).toBe(36n * USD); // 66 dollars left × 60 / 110 shares
    await run(aliceRefundD.built, alice.address);
    expect((await tokenAt(alice.address, usdUnit)) - aliceUsd).toBe(36n * USD);
    const bobRefundD = await bob.tranche.refund(d.campaignId);
    expect(bobRefundD.payout).toBe(30n * USD);
    await run(bobRefundD.built, bob.address);
    await run(await creator.tranche.close(d.campaignId), creator.address);
    expect(await creator.tranche.listCampaigns()).toHaveLength(0);
  }, 900_000);
});
