"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { useWallet } from "@/lib/client/wallet";
import { NETWORK_SITES, networkName } from "@/lib/config";

import { Logo } from "./bits";
import { DemoVideo } from "./DemoVideo";

const LINKS = [
  { href: "/explore", label: "Explore" },
  { href: "/#how", label: "How it works" },
  { href: "/start", label: "Start a project" },
  { href: "/me", label: "My pledges" },
];

export function Nav() {
  const path = usePathname();
  const [solid, setSolid] = useState(false);
  useEffect(() => {
    const on = () => setSolid(window.scrollY > 40);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <header className={`nav${solid ? " solid" : ""}`}>
      <div className="nav-inner">
        <Link className="logo" href="/" aria-label="Tranche home">
          <Logo />
          <span className="logo-word">TRANCHE</span>
        </Link>
        <NetworkSwitch />
        <nav className="nav-links" aria-label="Main">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} aria-current={path === l.href ? "page" : undefined}>
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="nav-end">
          <DemoVideo />
          <WalletButton />
        </div>
      </div>
    </header>
  );
}

/** Which network this copy of the app runs on, and a link to the other one. */
function NetworkSwitch() {
  const w = useWallet();
  const path = usePathname();
  const net = w.config.network;
  const other = net === "mainnet" ? "preprod" : "mainnet";
  const site = NETWORK_SITES[other];
  const label = networkName(net);
  if (!site) return <span className="net-chip" data-net={net}>{label}</span>;
  // A project lives on one network only, so its page sends you to the other network's list.
  const to = site + (path.startsWith("/p/") ? "/explore" : path);
  return (
    <a className="net-chip" data-net={net} href={to} title={`Switch to ${networkName(other)}`} aria-label={`${label}. Switch to ${networkName(other)}`}>
      {label}
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7" />
      </svg>
    </a>
  );
}

function WalletButton() {
  const w = useWallet();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  return (
    <div ref={box} style={{ position: "relative" }} className="wallet-box">
      <button type="button" className="btn btn-ink" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((o) => !o)}>
        {w.connected ? w.connected.name : w.connecting ? "Connecting…" : "Connect wallet"}
      </button>
      {open && (
        <div className="wallet-menu" role="menu">
          {w.connected ? (
            <>
              <p className="small muted" style={{ margin: "0 0 10px" }}>
                Connected to {w.connected.name} on {w.config.network}.
              </p>
              <Link href="/me" className="btn btn-soft" role="menuitem" onClick={() => setOpen(false)}>
                My pledges and payouts
              </Link>
              <button
                type="button"
                role="menuitem"
                className="btn btn-text"
                style={{ marginTop: 10 }}
                onClick={() => {
                  w.disconnect();
                  setOpen(false);
                }}
              >
                Disconnect
              </button>
            </>
          ) : w.wallets.length === 0 ? (
            <p className="small" style={{ margin: 0 }}>
              No Cardano wallet found in this browser. Install one such as Lace or Eternl, set it to {w.config.network}, then reload.
            </p>
          ) : (
            <>
              <p className="small muted" style={{ margin: "0 0 8px" }}>
                Choose a wallet set to {w.config.network}:
              </p>
              {w.wallets.map((x) => (
                <button
                  key={x.id}
                  type="button"
                  role="menuitem"
                  className="wallet-opt"
                  onClick={() => w.connect(x.id).then(() => setOpen(false)).catch(() => {})}
                >
                  {x.icon && <img src={x.icon} alt="" width={20} height={20} />}
                  {x.name}
                </button>
              ))}
            </>
          )}
          {w.error && (
            <p className="small" role="alert" style={{ color: "var(--danger)", margin: "10px 0 0" }}>
              {w.error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
