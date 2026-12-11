// What the browser may ask the chain provider through /api/chain, and the
// shape each argument must have. Kept apart from the route so it can be tested.

const HEX = /^[0-9a-fA-F]*$/;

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

/**
 * The arguments to pass to the provider, or null when the call is not allowed.
 * JSON turns an omitted argument into null (`[undefined]` → `[null]`), so null
 * reads as "not given"; Mesh calls fetchProtocolParameters() with no epoch.
 */
export function allowedCall(method: string, raw: unknown[]): unknown[] | null {
  const check = Object.hasOwn(METHODS, method) ? METHODS[method] : undefined;
  if (!check) return null;
  const args = raw.map((a) => (a === null ? undefined : a));
  while (args.length > 0 && args[args.length - 1] === undefined) args.pop();
  return check(args) ? args : null;
}
