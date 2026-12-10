"use client";
import { useWallet } from "@/lib/client/wallet";

/** An inline wallet picker for the place where the person wants to act. */
export function ConnectInline({ why }: { why: string }) {
  const w = useWallet();
  return (
    <div>
      <p className="small muted" style={{ margin: "0 0 8px" }}>
        {why}
      </p>
      {w.wallets.length === 0 ? (
        <p className="small" style={{ margin: 0 }}>
          No Cardano wallet found in this browser. Install one such as Lace or Eternl, switch it to {w.config.network}, and reload this page.
        </p>
      ) : (
        w.wallets.map((x) => (
          <button key={x.id} type="button" className="wallet-opt" disabled={w.connecting} onClick={() => w.connect(x.id).catch(() => {})}>
            {x.icon && <img src={x.icon} alt="" width={20} height={20} />}
            Connect {x.name}
          </button>
        ))
      )}
      {w.error && (
        <p className="small" role="alert" style={{ color: "var(--danger)", margin: "10px 0 0" }}>
          {w.error}
        </p>
      )}
    </div>
  );
}
