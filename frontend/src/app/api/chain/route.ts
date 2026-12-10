// The browser's only way to the chain. It names a provider method and its
// arguments; the server checks both against an allowlist and calls the
// provider with the key it alone holds. Works the same over Blockfrost or Koios.
import { chain } from "@/server/provider";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEX = /^[0-9a-fA-F]*$/;
const MAX_BODY = 256 * 1024;

const isHex = (v: unknown, max: number) => typeof v === "string" && v.length <= max && HEX.test(v);
const isAddr = (v: unknown) => typeof v === "string" && v.length <= 200 && /^[a-z0-9_]+$/.test(v);
const isNum = (v: unknown) => v === undefined || (typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 1e9);

type Check = (args: unknown[]) => boolean;
const METHODS: Record<string, Check> = {
  fetchAddressUTxOs: ([a, asset]) => isAddr(a) && (asset === undefined || isHex(asset, 120)),
  fetchUTxOs: ([h, i]) => isHex(h, 64) && isNum(i),
  fetchProtocolParameters: ([e]) => isNum(e),
  fetchCostModels: ([e]) => isNum(e),
  fetchAccountInfo: ([a]) => isAddr(a),
  fetchBlockInfo: ([h]) => isHex(h, 64),
  fetchTxInfo: ([h]) => isHex(h, 64),
  submitTx: ([tx]) => isHex(tx, 64 * 1024),
  evaluateTx: ([tx]) => isHex(tx, 64 * 1024),
  get: ([path]) => path === "blocks/latest",
};

/** Bigints cross the wire as {"$bigint":"..."}; the client revives them. */
const replacer = (_k: string, v: unknown) => (typeof v === "bigint" ? { $bigint: v.toString() } : v);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body, replacer), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

export async function POST(req: Request) {
  const setup = chain();
  if (!setup.ok) return json({ error: setup.reason }, 503);
  const text = await req.text();
  if (text.length > MAX_BODY) return json({ error: "Request too large" }, 413);
  let method: string;
  let args: unknown[];
  try {
    const body = JSON.parse(text) as { method?: unknown; args?: unknown };
    method = String(body.method);
    args = Array.isArray(body.args) ? body.args : [];
  } catch {
    return json({ error: "Bad request" }, 400);
  }
  const check = METHODS[method];
  if (!check || !check(args)) return json({ error: `Not allowed: ${method}` }, 400);

  try {
    if (method === "get") {
      // The latest block's time, in the shape Blockfrost uses, from either provider.
      if (setup.kind === "blockfrost") {
        const b = await setup.provider.get("blocks/latest");
        return json({ result: { time: b.time, slot: b.slot, height: b.height } });
      }
      const tip = (await setup.provider.get("tip")) as { block_time: number; abs_slot: number; block_no: number }[];
      const t = tip[0]!;
      return json({ result: { time: t.block_time, slot: t.abs_slot, height: t.block_no } });
    }
    const fn = (setup.provider as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[method];
    if (typeof fn !== "function") return json({ error: `The provider cannot ${method}` }, 501);
    const result = await fn.apply(setup.provider, args);
    return json({ result });
  } catch (e) {
    const message = e instanceof Error ? e.message : typeof e === "string" ? e : JSON.stringify(e);
    return json({ error: message.slice(0, 2000) }, 502);
  }
}
