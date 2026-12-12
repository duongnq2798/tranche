"use client";
// CIP-30 wallets (Lace, Eternl, …) and the Tranche contract bound to the one
// the person connects. Mesh and the off-chain library load only when the
// contract is first asked for, so a visitor who just reads never pays for them.
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { BuiltTx } from "@meshsdk/core";
import type { CommitteeDeployment, Reviewer, TrancheContract } from "tranche-off-chain";

import type { PublicConfig } from "@/lib/config";
import { walletName } from "@/lib/wallet-name";

type Cip30Api = Record<string, unknown> & { getNetworkId(): Promise<number>; getChangeAddress(): Promise<string> };
type Injected = { name?: string; icon?: string; apiVersion?: string; enable(): Promise<Cip30Api>; isEnabled?(): Promise<boolean> };
export type WalletInfo = { id: string; name: string; icon?: string };

type WalletState = {
  config: PublicConfig;
  wallets: WalletInfo[];
  connected: WalletInfo | null;
  connecting: boolean;
  error: string | null;
  connect(id: string): Promise<void>;
  disconnect(): void;
  /** The contract for the connected wallet (loads Mesh the first time). */
  contract(): Promise<TrancheContract>;
  /** The connected wallet's address and payment key hash. */
  key(): Promise<{ address: string; keyHash: string }>;
  /** Build the transaction that sets up a review committee, paid by the connected wallet. */
  setUpCommittee(members: string[], threshold: number): Promise<{ built: BuiltTx; deployment: CommitteeDeployment; reviewer: Reviewer }>;
};

const Ctx = createContext<WalletState | null>(null);
const STORE = "tranche.wallet";

function injected(): Record<string, Injected> {
  if (typeof window === "undefined") return {};
  return ((window as unknown as { cardano?: Record<string, Injected> }).cardano ?? {}) as Record<string, Injected>;
}

function listWallets(): WalletInfo[] {
  const out: WalletInfo[] = [];
  for (const [id, w] of Object.entries(injected())) {
    if (w && typeof w.enable === "function" && typeof w.name === "string") out.push({ id, name: walletName(w.name, id), icon: w.icon });
  }
  return out;
}

export function WalletProvider({ config, children }: { config: PublicConfig; children: ReactNode }) {
  const [wallets, setWallets] = useState<WalletInfo[]>([]);
  const [connected, setConnected] = useState<WalletInfo | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const api = useRef<Cip30Api | null>(null);
  const contractRef = useRef<Promise<TrancheContract> | null>(null);
  const keyRef = useRef<Promise<{ address: string; keyHash: string }> | null>(null);

  const connect = useCallback(
    async (id: string) => {
      setConnecting(true);
      setError(null);
      try {
        const w = injected()[id];
        if (!w) throw new Error("That wallet is not installed in this browser.");
        const a = await w.enable();
        const net = await a.getNetworkId();
        const want = config.network === "mainnet" ? 1 : 0;
        if (net !== want) {
          throw new Error(`Your wallet is on ${net === 1 ? "mainnet" : "a test network"}. Switch it to ${config.network} and connect again.`);
        }
        api.current = a;
        contractRef.current = null;
        keyRef.current = null;
        setConnected({ id, name: walletName(w.name, id), icon: w.icon });
        localStorage.setItem(STORE, id);
      } catch (e) {
        const msg = e instanceof Error ? e.message : (e as { info?: string })?.info ?? "The wallet refused to connect.";
        setError(msg);
        throw new Error(msg);
      } finally {
        setConnecting(false);
      }
    },
    [config.network],
  );

  useEffect(() => {
    // Wallets inject themselves shortly after load.
    const read = () => setWallets(listWallets());
    read();
    const t = setTimeout(read, 600);
    const remembered = localStorage.getItem(STORE);
    if (remembered) {
      const w = injected()[remembered];
      w?.isEnabled?.().then((on) => { if (on) connect(remembered).catch(() => {}); }).catch(() => {});
    }
    return () => clearTimeout(t);
  }, [connect]);

  const disconnect = useCallback(() => {
    api.current = null;
    contractRef.current = null;
    keyRef.current = null;
    setConnected(null);
    localStorage.removeItem(STORE);
  }, []);

  const contract = useCallback(() => {
    if (!api.current) return Promise.reject(new Error("Connect a wallet first."));
    if (!config.settings) return Promise.reject(new Error("Tranche is not deployed on this network yet."));
    const wallet = api.current;
    const settings = config.settings;
    const scriptRef = config.scriptRef ?? undefined;
    contractRef.current ??= (async () => {
      const [{ TrancheContract }, { ProxyProvider }] = await Promise.all([import("tranche-off-chain"), import("./proxy-provider")]);
      return new TrancheContract({ provider: new ProxyProvider(), network: config.network, wallet: wallet as never, settings, scriptRef });
    })();
    contractRef.current.catch(() => (contractRef.current = null));
    return contractRef.current;
  }, [config.network, config.settings, config.scriptRef]);

  const key = useCallback(() => {
    keyRef.current ??= contract().then((c) => c.walletKey());
    keyRef.current.catch(() => (keyRef.current = null));
    return keyRef.current;
  }, [contract]);

  const setUpCommittee = useCallback(
    async (members: string[], threshold: number) => {
      if (!api.current) throw new Error("Connect a wallet first.");
      const wallet = api.current;
      const [{ launchCommittee }, { ProxyProvider }] = await Promise.all([import("tranche-off-chain"), import("./proxy-provider")]);
      const r = await launchCommittee({ provider: new ProxyProvider(), network: config.network, wallet: wallet as never, members, threshold });
      return { built: r.built, deployment: r.deployment, reviewer: r.scripts.reviewer };
    },
    [config.network],
  );

  const value = useMemo(
    () => ({ config, wallets, connected, connecting, error, connect, disconnect, contract, key, setUpCommittee }),
    [config, wallets, connected, connecting, error, connect, disconnect, contract, key, setUpCommittee],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWallet(): WalletState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWallet outside WalletProvider");
  return v;
}
