"use client";
// One transaction from build to inclusion. The phases follow the chain, never
// ahead of it: "done" appears only once the transaction's outputs can be read
// back from the chain.
import { useCallback, useRef, useState } from "react";

import type { TxPhase } from "@/lib/tx-phase";

export type { TxPhase };

type Built = { txHash: string; sign(): Promise<unknown>; submit(): Promise<unknown> };

/** Words a person can act on, from whatever a wallet, the builder or the node threw. */
export function humanError(e: unknown): string {
  const raw =
    e instanceof Error ? e.message : typeof e === "string" ? e : ((e as { info?: string; message?: string })?.info ?? (e as { message?: string })?.message ?? JSON.stringify(e));
  const m = raw.toLowerCase();
  if (/(user (declined|rejected|canceled|cancelled)|declined|refused|code":\s*2|cancel)/.test(m)) return "You cancelled in your wallet. Nothing was sent.";
  if (/insufficient|not enough|balance/.test(m)) return "Your wallet does not have enough ADA for this, including the network fee and the returned deposit.";
  if (/no utxos|no utxo/.test(m)) return "Your wallet has no ADA on this network yet. Get test ADA from the Cardano faucet and try again.";
  if (/deadline has passed|no longer fundraising/.test(m)) return "This project stopped collecting before your pledge could go in.";
  if (/not deployed/.test(m)) return "Tranche is not deployed on this network yet.";
  return raw.length > 300 ? raw.slice(0, 300) + "…" : raw;
}

async function included(hash: string): Promise<boolean> {
  const res = await fetch("/api/chain", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ method: "fetchUTxOs", args: [hash] }),
  });
  if (!res.ok) return false;
  const body = (await res.json()) as { result?: unknown[] };
  return Array.isArray(body.result) && body.result.length > 0;
}

export function useTx() {
  const [phase, setPhase] = useState<TxPhase>({ kind: "idle" });
  const running = useRef(false);

  const run = useCallback(async (build: () => Promise<Built>): Promise<string | null> => {
    if (running.current) return null;
    running.current = true;
    try {
      setPhase({ kind: "building" });
      const built = await build();
      setPhase({ kind: "wallet" });
      await built.sign();
      await built.submit();
      const hash = built.txHash;
      setPhase({ kind: "sent", hash });
      const until = Date.now() + 6 * 60_000;
      while (Date.now() < until) {
        await new Promise((r) => setTimeout(r, 5_000));
        if (await included(hash).catch(() => false)) {
          setPhase({ kind: "done", hash, at: Date.now() });
          return hash;
        }
      }
      setPhase({ kind: "error", message: "Sent, but not seen on chain after 6 minutes. Check the explorer link before trying again." });
      return hash;
    } catch (e) {
      setPhase({ kind: "error", message: humanError(e) });
      return null;
    } finally {
      running.current = false;
    }
  }, []);

  const reset = useCallback(() => setPhase({ kind: "idle" }), []);
  return { phase, run, reset, busy: phase.kind === "building" || phase.kind === "wallet" || phase.kind === "sent" };
}
