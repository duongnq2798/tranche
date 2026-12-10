"use client";
// A button that builds, signs and sends one transaction, then shows its
// status until the chain has it. Asks once more first when `confirm` is set.
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";

import { TxStatus } from "@/components/bits";
import { useTx } from "@/lib/client/tx";
import { useWallet } from "@/lib/client/wallet";

type Built = { txHash: string; sign(): Promise<unknown>; submit(): Promise<unknown> };

export function ActionButton({
  label,
  build,
  done,
  confirm,
  tone = "ink",
  onDone,
}: {
  label: string;
  build: () => Promise<Built>;
  done: ReactNode;
  /** A sentence that names the consequence; shown before the second press. */
  confirm?: string;
  tone?: "ink" | "soft";
  onDone?: () => void;
}) {
  const { config } = useWallet();
  const { phase, run, busy } = useTx();
  const [asking, setAsking] = useState(false);
  const router = useRouter();
  useEffect(() => {
    if (phase.kind === "done") {
      onDone?.();
      router.refresh();
    }
  }, [phase.kind, onDone, router]);

  const go = () => {
    setAsking(false);
    void run(build);
  };
  return (
    <div style={{ marginTop: 12 }}>
      {asking ? (
        <div className="notice warn">
          <p style={{ margin: "0 0 10px" }}>{confirm}</p>
          <div className="two" style={{ marginTop: 0 }}>
            <button type="button" className="btn btn-ink" onClick={go}>
              Yes, {label.toLowerCase()}
            </button>
            <button type="button" className="btn btn-soft" onClick={() => setAsking(false)}>
              Not now
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className={`btn btn-${tone}`}
          style={{ width: "100%", height: 46 }}
          disabled={busy || phase.kind === "done"}
          onClick={() => (confirm ? setAsking(true) : go())}
        >
          {label}
        </button>
      )}
      <TxStatus phase={phase} network={config.network} done={done} />
    </div>
  );
}
