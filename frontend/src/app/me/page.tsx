import type { Metadata } from "next";

import { MyPage } from "@/components/MyPage";

export const metadata: Metadata = { title: "My pledges" };

export default function Me() {
  return (
    <main>
      <header className="app-head">
        <div className="wrap">
          <h1 className="serif">Your pledges and payouts</h1>
          <p>Read from Cardano for the wallet you connect. Nothing is stored about you.</p>
        </div>
      </header>
      <div className="app-main">
        <div className="wrap">
          <MyPage />
        </div>
      </div>
    </main>
  );
}
