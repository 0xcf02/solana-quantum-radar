import { Suspense } from "react";
import { Countdown } from "@/components/countdown";
import { Scanner } from "@/components/scanner";
import { ROADMAP } from "@/lib/constants";

const REPO_URL = "https://github.com/0xcf02/solana-quantum-radar";

const PRINCIPLES = [
  {
    title: "Your address is your public key",
    body: "A standard Solana address is the raw 32-byte Ed25519 public key. Bitcoin P2PKH hides keys behind a hash until first spend; Solana has no such layer. Every funded wallet is already exposed to Shor's algorithm on a cryptographically relevant quantum computer (CRQC).",
    tag: "isOffCurveAddress() === false",
  },
  {
    title: "PDAs have no key to steal",
    body: "Program Derived Addresses are chosen to fall off the edwards25519 curve, so no private key exists. They are immune at the keypair level and inherit risk only from the program, upgrade authority or multisig that controls them.",
    tag: "isOffCurveAddress() === true",
  },
  {
    title: "Authorities are the crown jewels",
    body: "Upgrade, mint, freeze, permanent-delegate and stake-withdraw authorities can move or rewrite value for everyone downstream. A single Ed25519 upgrade key is the closest thing Solana has to a CA root key.",
    tag: "authority chain",
  },
];

const TIMELINE = [
  { date: "Dec 3, 2026", label: "Solana Foundation + Anza publish the post-quantum plan" },
  { date: "Dec 9, 2026", label: "Post-Quantum Working Group launches (60+ members)" },
  { date: "Q1 2027", label: "PQ Key Registry: link PQ keys (Falcon-512, ML-DSA-44, SLH-DSA) to existing addresses" },
  { date: "Mar 31, 2027", label: "Phase 1: post-quantum asset security on mainnet", highlight: true },
  { date: "End of 2027", label: "Phase 2: post-quantum consensus" },
];

export default function Home() {
  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-5 py-8 sm:py-12">
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <svg viewBox="0 0 40 40" className="h-9 w-9" aria-hidden>
            <circle cx="20" cy="20" r="18" fill="none" stroke="#14f195" strokeOpacity=".5" />
            <circle cx="20" cy="20" r="11" fill="none" stroke="#14f195" strokeOpacity=".3" />
            <circle cx="20" cy="20" r="4" fill="none" stroke="#14f195" strokeOpacity=".3" />
            <path className="radar-sweep" d="M20 20 L20 2 A18 18 0 0 1 35.6 11 Z" fill="#14f195" fillOpacity=".35" />
            <circle cx="28" cy="13" r="1.8" fill="#9945ff" />
          </svg>
          <div>
            <div className="font-semibold tracking-tight">Solana Quantum Radar</div>
            <div className="text-xs text-slate-500">Post-quantum readiness scanner</div>
          </div>
        </div>
        <a href={REPO_URL} target="_blank" rel="noreferrer" className="rounded-lg border border-white/15 px-3 py-1.5 text-sm text-slate-300 hover:bg-white/5">
          GitHub ↗
        </a>
      </header>

      <section className="mt-12 sm:mt-16">
        <a
          href={ROADMAP.primarySource}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-400/5 px-3 py-1 text-xs text-emerald-200 hover:bg-emerald-400/10"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          <Countdown target={ROADMAP.phase1AssetSecurity} /> days to Solana&apos;s Phase 1 post-quantum deadline ({ROADMAP.phase1AssetSecurity})
        </a>
        <h1 className="mt-5 max-w-3xl text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl">
          On Solana, your address <span className="text-emerald-300">is</span> your public key.
        </h1>
        <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-400 sm:text-lg">
          Scan any wallet, PDA, token account, mint or program. Quantum Radar checks Ed25519 curve membership, walks the authority chain, measures value at
          risk, and maps the result to Solana&apos;s official post-quantum migration path.
        </p>
      </section>

      <section className="mt-10">
        <Suspense fallback={<div className="h-28 animate-pulse rounded-xl bg-white/[0.03]" />}>
          <Scanner />
        </Suspense>
      </section>

      <section className="mt-20">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-slate-400">Threat model</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          {PRINCIPLES.map((p) => (
            <div key={p.title} className="rounded-xl border border-white/10 bg-white/[0.02] p-5">
              <div className="font-medium">{p.title}</div>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">{p.body}</p>
              <code className="mt-3 inline-block rounded bg-black/40 px-2 py-1 font-mono text-[11px] text-emerald-300/90">{p.tag}</code>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-16 grid gap-8 lg:grid-cols-[1fr_1.2fr]">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-widest text-slate-400">Solana&apos;s post-quantum roadmap</h2>
          <ol className="mt-4 space-y-3 border-l border-white/10 pl-5">
            {TIMELINE.map((t) => (
              <li key={t.date} className="relative">
                <span className={`absolute -left-[25px] top-1.5 h-2 w-2 rounded-full ${t.highlight ? "bg-emerald-400" : "bg-white/30"}`} />
                <div className={`text-xs font-mono ${t.highlight ? "text-emerald-300" : "text-slate-500"}`}>{t.date}</div>
                <div className="text-sm text-slate-300">{t.label}</div>
              </li>
            ))}
          </ol>
        </div>
        <div className="rounded-xl border border-white/10 bg-white/[0.02] p-5 text-sm leading-relaxed text-slate-400">
          <h2 className="text-xs font-semibold uppercase tracking-widest text-slate-400">Why it matters now</h2>
          <p className="mt-3">
            Signatures are not like encryption: there is nothing to &quot;harvest now, decrypt later.&quot; The danger is that Solana public keys are{" "}
            <em>already</em> public, so the day a CRQC exists, there is no warning period. Every exposed key with value or authority becomes a target at
            once, and public balances let attackers rank targets in advance.
          </p>
          <p className="mt-3">
            Solana&apos;s plan lets wallets keep their address: derive post-quantum keys from the same seed, register them in a PQ Key Registry, and fall
            back to Ed25519-PoKoS (a zero-knowledge proof of seed ownership) if the curve breaks first. SIMD-0759 (typed transaction signers) would let
            post-quantum keys sign and pay fees natively. Quantum Radar tells you which of your accounts and authorities need that path first.
          </p>
        </div>
      </section>

      <footer className="mt-20 border-t border-white/10 pt-6 text-xs leading-relaxed text-slate-500">
        <p>
          Read-only analysis: Quantum Radar never asks for keys or signatures. Scores are heuristic exposure indicators, not financial or security advice.
          Sources:{" "}
          <a className="underline hover:text-slate-300" href={ROADMAP.primarySource} target="_blank" rel="noreferrer">
            solana.com/news/solana-is-going-post-quantum
          </a>
          ,{" "}
          <a className="underline hover:text-slate-300" href="https://solana.com/news/post-quantum-update-december-14" target="_blank" rel="noreferrer">
            Dec 14 update
          </a>
          ,{" "}
          <a className="underline hover:text-slate-300" href="https://www.helius.dev/blog/solana-quantum-readiness" target="_blank" rel="noreferrer">
            Helius roadmap explainer
          </a>
          . Built with @solana/kit and the @solana-program clients for the Quantum Solana hackathon.
        </p>
      </footer>
    </div>
  );
}
