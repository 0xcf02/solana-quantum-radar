/**
 * GET /api/scan?address=<base58>&cluster=mainnet-beta|devnet
 *
 * Server-side scan so RPC keys stay private and public endpoints are shielded
 * by a short-lived result cache and a per-IP rate limit.
 */
import { NextRequest, NextResponse } from "next/server";
import { InvalidAddressError, scanAddress } from "@/lib/scanner";
import type { Cluster, ScanReport } from "@/lib/types";

const CACHE_TTL_MS = 60_000;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 20;
const CLUSTERS: Cluster[] = ["mainnet-beta", "devnet"];

const cache = new Map<string, { at: number; report: ScanReport }>();
const hits = new Map<string, number[]>();

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear(); // bound memory
  return recent.length > RATE_MAX;
}

export async function GET(req: NextRequest) {
  const address = (req.nextUrl.searchParams.get("address") ?? "").trim();
  const clusterParam = req.nextUrl.searchParams.get("cluster") ?? "mainnet-beta";
  const cluster = (CLUSTERS as string[]).includes(clusterParam) ? (clusterParam as Cluster) : null;

  if (!address) return NextResponse.json({ error: "Missing ?address=" }, { status: 400 });
  if (!cluster) return NextResponse.json({ error: "cluster must be mainnet-beta or devnet" }, { status: 400 });

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (rateLimited(ip)) {
    return NextResponse.json({ error: "Too many scans. Try again in a minute." }, { status: 429, headers: { "retry-after": "60" } });
  }

  const key = `${cluster}:${address}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return NextResponse.json(hit.report, { headers: { "x-radar-cache": "hit" } });
  }

  try {
    const report = await scanAddress(address, cluster);
    cache.set(key, { at: Date.now(), report });
    if (cache.size > 500) cache.delete(cache.keys().next().value!);
    return NextResponse.json(report, { headers: { "x-radar-cache": "miss" } });
  } catch (err) {
    if (err instanceof InvalidAddressError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("scan failed", err);
    return NextResponse.json(
      { error: "All RPC endpoints failed or were rate limited. Retry shortly, or configure SOLANA_RPC_MAINNET / SOLANA_RPC_DEVNET." },
      { status: 502 },
    );
  }
}
