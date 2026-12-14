"use client";

import { useState } from "react";
import type { AuthorityInfo, Finding, RiskTier, ScanReport, Severity } from "@/lib/types";

const TIER_STYLE: Record<RiskTier, { ring: string; text: string; bg: string }> = {
  CRITICAL: { ring: "#ef4444", text: "text-red-400", bg: "bg-red-500/10 border-red-500/40" },
  HIGH: { ring: "#f97316", text: "text-orange-400", bg: "bg-orange-500/10 border-orange-500/40" },
  ELEVATED: { ring: "#f59e0b", text: "text-amber-300", bg: "bg-amber-500/10 border-amber-500/40" },
  LOW: { ring: "#38bdf8", text: "text-sky-300", bg: "bg-sky-500/10 border-sky-500/40" },
  MINIMAL: { ring: "#14f195", text: "text-emerald-300", bg: "bg-emerald-500/10 border-emerald-500/40" },
};

const SEV_STYLE: Record<Severity, string> = {
  critical: "bg-red-500/15 text-red-300 border-red-500/40",
  high: "bg-orange-500/15 text-orange-300 border-orange-500/40",
  medium: "bg-amber-500/15 text-amber-200 border-amber-500/40",
  low: "bg-sky-500/15 text-sky-200 border-sky-500/40",
  info: "bg-white/5 text-slate-300 border-white/15",
};

const explorer = (addr: string, cluster: string) =>
  `https://explorer.solana.com/address/${addr}${cluster === "devnet" ? "?cluster=devnet" : ""}`;

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

const usd = (n: number | null | undefined) =>
  n === null || n === undefined
    ? "n/a"
    : n >= 1e9
      ? `$${(n / 1e9).toFixed(2)}B`
      : n >= 1e6
        ? `$${(n / 1e6).toFixed(2)}M`
        : n >= 1e3
          ? `$${(n / 1e3).toFixed(1)}k`
          : `$${n.toFixed(2)}`;

const date = (t: number | null) => (t ? new Date(t * 1000).toISOString().slice(0, 10) : "n/a");

function Gauge({ score, tier }: { score: number; tier: RiskTier }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative h-36 w-36 shrink-0">
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
        <circle cx="60" cy="60" r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="10" />
        <circle
          cx="60"
          cy="60"
          r={r}
          fill="none"
          stroke={TIER_STYLE[tier].ring}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={`${(score / 100) * c} ${c}`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-4xl font-semibold tabular-nums">{score}</span>
        <span className="text-[10px] uppercase tracking-widest text-slate-400">/ 100 exposure</span>
      </div>
    </div>
  );
}

function KeyBadge({ keyClass }: { keyClass: AuthorityInfo["keyClass"] }) {
  if (!keyClass) return <span className="rounded border border-white/15 px-1.5 py-0.5 text-[11px] text-slate-400">none</span>;
  return keyClass === "ed25519-pubkey" ? (
    <span className="rounded border border-red-500/40 bg-red-500/10 px-1.5 py-0.5 text-[11px] text-red-300">on-curve · Ed25519</span>
  ) : (
    <span className="rounded border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-[11px] text-emerald-300">off-curve · no key</span>
  );
}

function Card({ title, children, className = "" }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border border-white/10 bg-white/[0.02] p-5 ${className}`}>
      <h3 className="mb-3 text-xs font-semibold uppercase tracking-widest text-slate-400">{title}</h3>
      {children}
    </section>
  );
}

function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wider text-slate-500">{label}</div>
      <div className="mt-0.5 font-medium">{value}</div>
      {sub ? <div className="text-xs text-slate-500">{sub}</div> : null}
    </div>
  );
}

function FindingRow({ f }: { f: Finding }) {
  return (
    <li className="flex gap-3 border-t border-white/5 py-3 first:border-t-0 first:pt-0">
      <div className="w-12 shrink-0 text-right font-mono text-sm tabular-nums text-slate-300">+{f.points}</div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded border px-1.5 py-0.5 text-[10px] uppercase tracking-wider ${SEV_STYLE[f.severity]}`}>{f.severity}</span>
          <span className="font-medium">{f.title}</span>
          <span className="font-mono text-[10px] text-slate-500">{f.id}</span>
        </div>
        <p className="mt-1 text-sm leading-relaxed text-slate-400">{f.detail}</p>
      </div>
    </li>
  );
}

export function ReportView({ report }: { report: ScanReport }) {
  const [showJson, setShowJson] = useState(false);
  const t = TIER_STYLE[report.tier];
  const onCurve = report.keyClass === "ed25519-pubkey";
  const v = report.value;
  const a = report.activity;
  const pc = report.details?.programControl;

  return (
    <div className="mt-8 space-y-5">
      {/* Headline */}
      <section className={`flex flex-col gap-6 rounded-2xl border p-6 sm:flex-row sm:items-center ${t.bg}`}>
        <Gauge score={report.score} tier={report.tier} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`text-2xl font-semibold tracking-tight ${t.text}`}>{report.tier}</span>
            <span className="rounded-full border border-white/15 px-2 py-0.5 text-xs text-slate-300">{report.kindLabel}</span>
            <span className="rounded-full border border-white/15 px-2 py-0.5 text-xs text-slate-400">{report.cluster}</span>
          </div>
          <a
            href={explorer(report.address, report.cluster)}
            target="_blank"
            rel="noreferrer"
            className="mt-2 block break-all font-mono text-sm text-slate-300 underline decoration-white/20 underline-offset-4 hover:text-white"
          >
            {report.address}
          </a>
          <p className="mt-3 text-sm leading-relaxed text-slate-300">{report.summary}</p>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Key classification */}
        <Card title="Key classification">
          <div className="flex items-start gap-3">
            <div
              className={`mt-0.5 h-3 w-3 shrink-0 rounded-full ${onCurve ? "bg-red-400 shadow-[0_0_12px] shadow-red-500" : "bg-emerald-400 shadow-[0_0_12px] shadow-emerald-500"}`}
            />
            <div>
              <div className="font-medium">
                {onCurve ? "On the Ed25519 curve: the address is a public key" : "Off-curve: no private key exists"}
              </div>
              <p className="mt-1 text-sm leading-relaxed text-slate-400">
                {onCurve
                  ? "The 32 bytes decompress to a valid edwards25519 point (RFC 8032), so Shor's algorithm on a CRQC could derive the private scalar from the address alone. There is no hash layer like Bitcoin's P2PKH."
                  : "The 32 bytes do not decompress to a curve point, as with Program Derived Addresses, so there is no private key to recover. Control is inherited from the program and authorities behind the account."}
              </p>
              <p className="mt-2 font-mono text-[11px] text-slate-500">
                check: isOffCurveAddress(address) → {String(!onCurve)} · @solana/kit
              </p>
            </div>
          </div>
        </Card>

        {/* Account facts */}
        <Card title="On-chain facts">
          <div className="grid grid-cols-2 gap-4 text-sm">
            <Stat label="Owner program" value={report.ownerLabel ?? (report.ownerProgram ? short(report.ownerProgram) : "n/a")} />
            <Stat label="SOL balance" value={`${(report.lamports / 1e9).toLocaleString("en-US", { maximumFractionDigits: 4 })} SOL`} />
            {v ? (
              <Stat
                label="Value at risk"
                value={v.priced ? usd(v.totalUsd) : "unpriced"}
                sub={`${v.nonZeroTokenPositions} token position(s) · ${v.tokenAccounts} token account(s)`}
              />
            ) : null}
            {a ? (
              <Stat
                label="Transactions"
                value={`${a.signatureCount}${a.capped ? "+" : ""}`}
                sub={`last ${date(a.newestBlockTime)}${a.signedRecently !== null ? ` · ${a.signedRecently ? "signed recently" : "not a recent signer"}` : ""}`}
              />
            ) : null}
            {pc && pc.mode !== "unknown" ? (
              <Stat
                label={report.kind.includes("program") ? "Upgradeability" : "Controlling program"}
                value={pc.mode}
                sub={pc.lastDeploySlot ? `last deploy slot ${pc.lastDeploySlot.toLocaleString("en-US")}` : undefined}
              />
            ) : null}
            {report.details?.mint ? (
              <Stat
                label="Supply"
                value={report.details.mint.supply.toLocaleString("en-US", { maximumFractionDigits: 0 })}
                sub={report.details.mint.supplyUsd !== null ? `≈ ${usd(report.details.mint.supplyUsd)}` : undefined}
              />
            ) : null}
          </div>
        </Card>
      </div>

      {/* Authority chain */}
      {report.authorities.length > 0 ? (
        <Card title="Authority chain: who can move or change this?">
          <ul className="divide-y divide-white/5">
            {report.authorities.map((au, i) => (
              <li key={`${au.role}-${i}`} className="grid gap-1 py-3 first:pt-0 last:pb-0 sm:grid-cols-[220px_1fr]">
                <div className="text-sm font-medium text-slate-200">{au.role}</div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {au.address ? (
                      <a
                        href={explorer(au.address, report.cluster)}
                        target="_blank"
                        rel="noreferrer"
                        className="break-all font-mono text-xs text-slate-300 underline decoration-white/20 underline-offset-4 hover:text-white"
                      >
                        {au.address}
                      </a>
                    ) : null}
                    <KeyBadge keyClass={au.keyClass} />
                    {au.ownerLabel ? <span className="text-[11px] text-slate-400">{au.ownerLabel}</span> : null}
                  </div>
                  {au.note ? <p className="mt-1 text-xs leading-relaxed text-slate-400">{au.note}</p> : null}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {/* Findings */}
      <Card title={`Scoring breakdown (${report.findings.length} rules fired)`}>
        <ul>
          {report.findings.map((f) => (
            <FindingRow key={f.id + f.title} f={f} />
          ))}
        </ul>
        <div className="mt-3 border-t border-white/10 pt-3 text-right font-mono text-sm text-slate-300">
          total = min(100, Σ) = <span className={t.text}>{report.score}</span>
        </div>
      </Card>

      {/* Holdings */}
      {v && v.topHoldings.length > 0 ? (
        <Card title="Largest token positions">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="pb-2 font-normal">Mint</th>
                  <th className="pb-2 font-normal">Program</th>
                  <th className="pb-2 text-right font-normal">Amount</th>
                  <th className="pb-2 text-right font-normal">USD</th>
                </tr>
              </thead>
              <tbody>
                {v.topHoldings.map((h) => (
                  <tr key={h.mint + h.program} className="border-t border-white/5">
                    <td className="py-1.5 font-mono text-xs">
                      <a href={explorer(h.mint, report.cluster)} target="_blank" rel="noreferrer" className="hover:underline">
                        {short(h.mint)}
                      </a>
                    </td>
                    <td className="py-1.5 text-xs text-slate-400">{h.program}</td>
                    <td className="py-1.5 text-right tabular-nums">{h.uiAmount.toLocaleString("en-US", { maximumFractionDigits: 4 })}</td>
                    <td className="py-1.5 text-right tabular-nums">{usd(h.usdValue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {/* Recommendations */}
      <Card title="Migration playbook (aligned with Solana's post-quantum roadmap)">
        <ol className="space-y-4">
          {report.recommendations.map((r, i) => (
            <li key={r.title} className="flex gap-3">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-emerald-500/40 text-xs text-emerald-300">
                {i + 1}
              </span>
              <div>
                <div className="font-medium">{r.title}</div>
                <p className="mt-1 text-sm leading-relaxed text-slate-400">{r.detail}</p>
                {r.roadmapRef ? (
                  r.roadmapRef.startsWith("http") ? (
                    <a href={r.roadmapRef} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs text-emerald-300/80 hover:underline">
                      solana.com · post-quantum plan ↗
                    </a>
                  ) : (
                    <span className="mt-1 inline-block text-xs text-emerald-300/80">{r.roadmapRef}</span>
                  )
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      </Card>

      {report.warnings.length > 0 ? (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-200">
          {report.warnings.map((w) => (
            <div key={w}>⚠ {w}</div>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
        <span>
          Slot {report.slot?.toLocaleString("en-US") ?? "n/a"} · {report.scannedAt.replace("T", " ").slice(0, 19)} UTC · RPC {report.rpc.endpoint} (
          {report.rpc.attempts} calls, {report.rpc.fallbacks} fallbacks)
        </span>
        <button onClick={() => setShowJson((s) => !s)} className="rounded border border-white/15 px-2 py-1 hover:bg-white/5">
          {showJson ? "Hide" : "Show"} raw JSON
        </button>
      </div>
      {showJson ? (
        <pre className="max-h-[480px] overflow-auto rounded-lg border border-white/10 bg-black/40 p-4 text-[11px] leading-relaxed text-slate-300">
          {JSON.stringify(report, null, 2)}
        </pre>
      ) : null}
    </div>
  );
}
