import type { Metadata } from "next";
import { CONTENT_LIMITS, DEFAULT_PARAMS, DEFAULT_RESERVE } from "tranche-off-chain";

import { Landscape } from "@/components/bits";
import { StartForm } from "@/components/StartForm";
import { stablecoinsOn } from "@/lib/config";
import { publicConfig } from "@/server/public-config";

export const metadata: Metadata = { title: "Start a project" };

export default function Start() {
  return (
    <main>
      <header className="app-head">
        <Landscape id="st" lift={420} />
        <div className="wrap" style={{ position: "relative" }}>
          <h1 className="serif">Raise with a plan people can trust.</h1>
          <p>Split your goal into milestones, name who checks each one, and get paid as you deliver.</p>
        </div>
      </header>
      <div className="app-main">
        <div className="wrap">
          <StartForm
            limits={{ ...CONTENT_LIMITS }}
            reserve={DEFAULT_RESERVE.toString()}
            feeBps={DEFAULT_PARAMS.feeBps}
            stablecoins={stablecoinsOn(publicConfig().network)}
          />
        </div>
      </div>
    </main>
  );
}
