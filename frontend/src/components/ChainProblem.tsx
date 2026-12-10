import Link from "next/link";

import type { ReadResult } from "@/server/campaigns";

/** What to show when campaigns cannot be read: says why, and what helps. */
export function ChainProblem({ result, network }: { result: Extract<ReadResult, { ok: false }>; network: string }) {
  if (result.reason === "not-deployed") {
    return (
      <div className="empty">
        <h2>Not live on {network} yet</h2>
        <p>The contracts are built and tested, and are being deployed to {network}. Projects will appear here as soon as they launch.</p>
        <p>
          <Link className="btn btn-ink" href="/#how">
            See how it works
          </Link>
        </p>
      </div>
    );
  }
  if (result.reason === "no-provider") {
    return (
      <div className="empty">
        <h2>This copy is not connected to Cardano</h2>
        <p>The site needs a chain provider key on the server to read projects. {result.message}</p>
      </div>
    );
  }
  return (
    <div className="notice err" role="alert">
      <b>Cardano could not be read just now</b>
      The chain provider did not answer. Reload in a moment.
      <div className="mono small" style={{ marginTop: 6 }}>
        {result.message.slice(0, 200)}
      </div>
    </div>
  );
}
