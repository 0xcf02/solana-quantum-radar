/**
 * Solana Kit RPC with multi-endpoint fallback.
 *
 * We plug a custom `RpcTransport` into `createSolanaRpcFromTransport` so the
 * rest of the code uses the fully-typed Kit RPC API (`rpc.getAccountInfo(...).send()`)
 * while every request transparently gets:
 *   - per-request timeout
 *   - retry with exponential backoff + jitter, honouring `Retry-After`
 *   - rotation across endpoints on HTTP 429/5xx, network errors, and
 *     JSON-RPC throttling codes; the last healthy endpoint becomes sticky.
 *
 * Endpoints: env vars first (comma-separated), then free public endpoints, so the
 * app works with zero API keys:
 *   SOLANA_RPC_MAINNET="https://mainnet.helius-rpc.com/?api-key=...,https://..."
 *   SOLANA_RPC_DEVNET="https://devnet.helius-rpc.com/?api-key=..."
 */
import {
  createDefaultRpcTransport,
  createSolanaRpcFromTransport,
  isSolanaError,
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
  type RpcTransport,
} from "@solana/kit";
import type { Cluster } from "./types";

const PUBLIC_ENDPOINTS: Record<Cluster, string[]> = {
  "mainnet-beta": [
    "https://api.mainnet-beta.solana.com",
    "https://solana-rpc.publicnode.com",
  ],
  devnet: ["https://api.devnet.solana.com"],
};

const ENV_KEYS: Record<Cluster, string> = {
  "mainnet-beta": "SOLANA_RPC_MAINNET",
  devnet: "SOLANA_RPC_DEVNET",
};

export function endpointsFor(cluster: Cluster): string[] {
  const fromEnv = (process.env[ENV_KEYS[cluster]] ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => /^https?:\/\//.test(s));
  return [...new Set([...fromEnv, ...PUBLIC_ENDPOINTS[cluster]])];
}

/** Strip API keys / paths before showing an endpoint to users. */
export function redactEndpoint(url: string): string {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}${u.pathname === "/" ? "" : "/…"}`;
  } catch {
    return "custom-endpoint";
  }
}

const RETRYABLE_HTTP = new Set([408, 425, 429, 500, 502, 503, 504]);
// JSON-RPC level codes providers use for throttling / lagging nodes.
const RETRYABLE_RPC_CODES = new Set([429, -32005, -32429, -32007, -32004, -32603]);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface RpcStats {
  endpoints: string[];
  /** Index of the endpoint that served the most recent successful call. */
  preferred: number;
  attempts: number;
  fallbacks: number;
  /** Circuit breaker: endpoint index → epoch ms until which it is skipped. */
  cooldownUntil: number[];
  /** RPC methods that were served by a non-primary endpoint (may be lower fidelity). */
  fallbackMethods: Set<string>;
}

const COOLDOWN_MS = 15_000;

class RetryableResponse extends Error {}

function methodOf(payload: unknown): string {
  return typeof payload === "object" && payload !== null && "method" in payload
    ? String((payload as { method: unknown }).method)
    : "unknown";
}

function createFallbackTransport(
  stats: RpcStats,
  { timeoutMs = 12_000, maxAttempts }: { timeoutMs?: number; maxAttempts?: number } = {},
): RpcTransport {
  const transports = stats.endpoints.map((url) => createDefaultRpcTransport({ url }));
  const n = transports.length;
  const attemptsAllowed = maxAttempts ?? Math.max(6, n * 3);

  return (async (config: Parameters<RpcTransport>[0]) => {
    const method = methodOf(config.payload);
    // Healthy endpoints first (in configured priority order), cooling-down ones last.
    const now = Date.now();
    const order = [...Array(n).keys()].sort(
      (a, b) => Number(stats.cooldownUntil[a] > now) - Number(stats.cooldownUntil[b] > now) || a - b,
    );
    const tried = new Set<number>();
    /** Endpoints that answered this method with a deterministic error (capability gap). */
    const incapable = new Set<number>();
    let lastErr: unknown;
    let lastRpcErrorResponse: unknown = null;
    let cursor = 0;

    for (let attempt = 0; attempt < attemptsAllowed; attempt++) {
      let idx = order[cursor++ % n];
      if (incapable.has(idx) && incapable.size < n) {
        while (incapable.has(idx)) idx = order[cursor++ % n];
      }
      tried.add(idx);
      stats.attempts++;
      if (attempt > 0) stats.fallbacks++;
      let retryAfterMs = 0;
      const signals = [AbortSignal.timeout(timeoutMs)];
      if (config.signal) signals.push(config.signal);
      try {
        const res = await transports[idx]({ ...config, signal: AbortSignal.any(signals) });
        const rpcErr = (res as { error?: { code?: number } } | null)?.error;
        if (rpcErr) {
          if (typeof rpcErr.code === "number" && RETRYABLE_RPC_CODES.has(rpcErr.code)) {
            throw new RetryableResponse(`JSON-RPC ${rpcErr.code}`);
          }
          // Providers differ in capabilities (blocked methods, pruned indexes).
          // Try the next provider before surfacing a deterministic error.
          lastRpcErrorResponse = res;
          incapable.add(idx);
          if (incapable.size < n) continue; // a capable endpoint may still answer (after backoff)
          return res; // every endpoint rejected it: let Kit raise the typed SolanaError
        }
        stats.preferred = idx;
        if (idx !== 0) stats.fallbackMethods.add(method);
        return res;
      } catch (err) {
        if (config.signal?.aborted) throw err; // caller cancelled
        lastErr = err;
        if (isSolanaError(err, SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR)) {
          const { statusCode, headers } = err.context;
          if (!RETRYABLE_HTTP.has(statusCode)) {
            incapable.add(idx);
            if (incapable.size < n) continue; // e.g. 403 on a blocked method: try another provider
            throw err;
          }
          const ra = Number(headers?.get?.("retry-after"));
          if (Number.isFinite(ra) && ra > 0) retryAfterMs = Math.min(ra * 1000, 3000);
        }
        // Throttling, timeouts and network failures: open the breaker and back off.
        stats.cooldownUntil[idx] = Date.now() + COOLDOWN_MS;
        if (attempt < attemptsAllowed - 1) {
          const backoff = Math.min(250 * 2 ** Math.floor(attempt / n), 2000) + Math.random() * 150;
          await sleep(Math.max(backoff, retryAfterMs));
        }
      }
    }
    if (lastRpcErrorResponse) return lastRpcErrorResponse;
    throw lastErr instanceof Error ? lastErr : new Error("RPC request failed on all endpoints");
  }) as RpcTransport;
}

export function createRadarRpc(cluster: Cluster) {
  const endpoints = endpointsFor(cluster);
  const stats: RpcStats = {
    endpoints,
    preferred: 0,
    attempts: 0,
    fallbacks: 0,
    cooldownUntil: endpoints.map(() => 0),
    fallbackMethods: new Set(),
  };
  const rpc = createSolanaRpcFromTransport(createFallbackTransport(stats));
  return { rpc, stats };
}

export type RadarRpc = ReturnType<typeof createRadarRpc>["rpc"];
