// Every live campaign as JSON, for pages that sort them by the visitor's wallet.
import { readCampaigns } from "@/server/campaigns";

export const runtime = "nodejs";
export const revalidate = 15;

export async function GET() {
  const result = await readCampaigns();
  return Response.json(result, { status: result.ok ? 200 : 503 });
}
