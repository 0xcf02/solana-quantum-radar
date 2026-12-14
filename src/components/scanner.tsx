"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { SAMPLES } from "@/lib/samples";
import type { Cluster, ScanReport } from "@/lib/types";
import { ReportView } from "./report-view";

const STEPS = [
  "Checking Ed25519 curve membership…",
  "Fetching account & owner program…",
  "Resolving authority chain…",
  "Measuring value at risk…",
  "Sampling transaction history…",
];

export function Scanner() {
  const router = useRouter();
  const params = useSearchParams();
  const [address, setAddress] = useState(params.get("address") ?? "");
  const [cluster, setCluster] = useState<Cluster>(params.get("cluster") === "devnet" ? "devnet" : "mainnet-beta");
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ScanReport | null>(null);
  const autoRan = useRef(false);

  const scan = useCallback(
    async (addr: string, cl: Cluster) => {
      const target = addr.trim();
      if (!target) return;
      setLoading(true);
      setError(null);
      setReport(null);
      setStep(0);
      const timer = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 700);
      router.replace(`/?address=${encodeURIComponent(target)}&cluster=${cl}`, { scroll: false });
      try {
        const res = await fetch(`/api/scan?address=${encodeURIComponent(target)}&cluster=${cl}`);
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? `Scan failed (${res.status})`);
        setReport(body as ScanReport);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        clearInterval(timer);
        setLoading(false);
      }
    },
    [router],
  );

  useEffect(() => {
    const initial = params.get("address");
    if (initial && !autoRan.current) {
      autoRan.current = true;
      void scan(initial, params.get("cluster") === "devnet" ? "devnet" : "mainnet-beta");
    }
  }, [params, scan]);

  return (
    <div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void scan(address, cluster);
        }}
        className="flex flex-col gap-3 sm:flex-row"
      >
        <input
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="Paste any Solana address: wallet, PDA, token account, mint, program…"
          spellCheck={false}
          autoComplete="off"
          aria-label="Solana address"
          className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black/40 px-4 py-3 font-mono text-sm outline-none placeholder:font-sans placeholder:text-slate-500 focus:border-emerald-400/60"
        />
        <select
          value={cluster}
          onChange={(e) => setCluster(e.target.value as Cluster)}
          aria-label="Cluster"
          className="rounded-xl border border-white/15 bg-black/40 px-3 py-3 text-sm outline-none focus:border-emerald-400/60"
        >
          <option value="mainnet-beta">Mainnet</option>
          <option value="devnet">Devnet</option>
        </select>
        <button
          type="submit"
          disabled={loading || !address.trim()}
          className="rounded-xl bg-emerald-400 px-6 py-3 text-sm font-semibold text-black transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {loading ? "Scanning…" : "Scan"}
        </button>
      </form>

      <div className="mt-4">
        <div className="mb-2 text-[11px] uppercase tracking-widest text-slate-500">One-click samples (live mainnet)</div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {SAMPLES.map((s) => (
            <button
              key={s.id}
              type="button"
              disabled={loading}
              onClick={() => {
                setAddress(s.address);
                setCluster(s.cluster);
                void scan(s.address, s.cluster);
              }}
              className="rounded-lg border border-white/10 bg-white/[0.02] p-3 text-left transition hover:border-emerald-400/40 hover:bg-white/[0.04] disabled:opacity-50"
            >
              <div className="text-sm font-medium">{s.label}</div>
              <div className="mt-0.5 text-xs leading-snug text-slate-400">{s.blurb}</div>
              <div className="mt-1 font-mono text-[10px] text-slate-500">
                {s.address.slice(0, 6)}…{s.address.slice(-4)}
              </div>
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="mt-8 flex items-center gap-4 rounded-xl border border-white/10 bg-white/[0.02] p-5" role="status">
          <svg viewBox="0 0 40 40" className="h-10 w-10">
            <circle cx="20" cy="20" r="18" fill="none" stroke="rgba(20,241,149,0.25)" />
            <circle cx="20" cy="20" r="11" fill="none" stroke="rgba(20,241,149,0.15)" />
            <path className="radar-sweep" d="M20 20 L20 2 A18 18 0 0 1 35.6 11 Z" fill="rgba(20,241,149,0.35)" />
          </svg>
          <div className="text-sm text-slate-300">{STEPS[step]}</div>
        </div>
      ) : null}

      {error ? (
        <div className="mt-8 rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-200" role="alert">
          {error}
        </div>
      ) : null}

      {report ? <ReportView report={report} /> : null}
    </div>
  );
}
