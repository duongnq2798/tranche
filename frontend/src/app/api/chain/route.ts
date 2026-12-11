// The browser's only way to the chain. It names a provider method and its
// arguments; the server checks both against an allowlist and calls the
// provider with the key it alone holds. Works the same over Blockfrost or Koios.
import { allowedCall } from "@/server/chain-allowlist";
import { chain, redactSecrets } from "@/server/provider";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY = 256 * 1024;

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
  // Refuse an oversized body before reading it, when its size is declared.
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return json({ error: "Request too large" }, 413);
  const text = await req.text();
  if (text.length > MAX_BODY) return json({ error: "Request too large" }, 413);
  let method: string;
  let raw: unknown[];
  try {
    const body = JSON.parse(text) as { method?: unknown; args?: unknown };
    method = String(body.method);
    raw = Array.isArray(body.args) ? body.args : [];
  } catch {
    return json({ error: "Bad request" }, 400);
  }
  const args = allowedCall(method, raw);
  if (!args) return json({ error: `Not allowed: ${method}` }, 400);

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
    // The message stays (a refused transaction says why), but never a secret.
    return json({ error: redactSecrets(message).slice(0, 2000) }, 502);
  }
}
