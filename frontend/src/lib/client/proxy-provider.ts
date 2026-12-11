// A Mesh provider for the browser that reads and submits through /api/chain,
// so no provider key is ever sent to the page. Loaded only on intent.
import type { IEvaluator, IFetcher, ISubmitter } from "@meshsdk/core";

const revive = (_k: string, v: unknown) =>
  v && typeof v === "object" && "$bigint" in (v as Record<string, unknown>) ? BigInt((v as { $bigint: string }).$bigint) : v;

async function call<T>(method: string, args: unknown[]): Promise<T> {
  const res = await fetch("/api/chain", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ method, args }),
  });
  const body = JSON.parse(await res.text(), revive) as { result?: T; error?: string };
  if (!res.ok || body.error) throw new Error(body.error ?? `Chain request failed (${res.status})`);
  return body.result as T;
}

const unsupported = (name: string) => () => Promise.reject(new Error(`${name} is not available in the browser`));

export class ProxyProvider implements IFetcher, ISubmitter, IEvaluator {
  fetchAddressUTxOs = (address: string, asset?: string) => call<never>("fetchAddressUTxOs", asset ? [address, asset] : [address]);
  fetchUTxOs = (hash: string, index?: number) => call<never>("fetchUTxOs", index === undefined ? [hash] : [hash, index]);
  fetchProtocolParameters = (epoch?: number) => call<never>("fetchProtocolParameters", epoch === undefined || Number.isNaN(epoch) ? [] : [epoch]);
  fetchCostModels = (epoch?: number) => call<never>("fetchCostModels", epoch === undefined ? [] : [epoch]);
  fetchAccountInfo = (address: string) => call<never>("fetchAccountInfo", [address]);
  fetchBlockInfo = (hash: string) => call<never>("fetchBlockInfo", [hash]);
  fetchTxInfo = (hash: string) => call<never>("fetchTxInfo", [hash]);
  submitTx = (tx: string) => call<string>("submitTx", [tx]);
  evaluateTx = (tx: string) => call<never>("evaluateTx", [tx]);
  get = (url: string) => call<never>("get", [url]);
  fetchAddressTxs = unsupported("fetchAddressTxs");
  fetchAssetAddresses = unsupported("fetchAssetAddresses");
  fetchAssetMetadata = unsupported("fetchAssetMetadata");
  fetchCollectionAssets = unsupported("fetchCollectionAssets");
  fetchGovernanceProposal = unsupported("fetchGovernanceProposal");
}
