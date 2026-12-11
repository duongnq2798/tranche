// The keeper, run by Vercel Cron (see vercel.json): batch waiting pledges,
// finalize closed collections, end overdue reviews. One transaction a round.
//
// Off unless KEEPER_MNEMONIC (the wallet that pays the fees) and CRON_SECRET
// are set. Vercel sends CRON_SECRET as a bearer token on every cron call; any
// other caller is refused. The keeper can only do what any visitor could:
// the contract pins every amount.
import { timingSafeEqual } from "node:crypto";

import { runKeeper } from "@/server/keeper";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(header: string | null): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || !header) return false;
  const want = Buffer.from(`Bearer ${secret}`);
  const got = Buffer.from(header);
  return want.length === got.length && timingSafeEqual(want, got);
}

export async function GET(request: Request) {
  if (!authorized(request.headers.get("authorization"))) {
    return Response.json({ ok: false, error: "Not allowed." }, { status: 401 });
  }
  const outcome = await runKeeper();
  return Response.json(outcome, { status: outcome.ok ? 200 : 503 });
}
