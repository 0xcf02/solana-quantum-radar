# Solana Quantum Radar

**Post-quantum readiness scanner for Solana accounts.** Paste any address: a wallet, PDA, token account, mint, stake/vote account or program. Quantum Radar tells you how exposed it is to a cryptographically relevant quantum computer (CRQC), why, and what to do about it under Solana's official post-quantum roadmap.

> On Solana, your address **is** your public key.

Built for the **Quantum Solana** hackathon (`#quantum-`).

- **Live demo:** https://solana-quantum-radar.vercel.app
- **Try a preset:** [USDC mint](https://solana-quantum-radar.vercel.app/?address=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v&cluster=mainnet-beta) · [Jupiter v6 program](https://solana-quantum-radar.vercel.app/?address=JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4&cluster=mainnet-beta)
- **Stack:** Next.js 16 (App Router) · TypeScript · Tailwind CSS v4 · **`@solana/kit` 8** · official **`@solana-program/*`** clients (token, token-2022, stake, system, loader-v3)
- **No API keys required:** ships with public RPC fallback, and you can optionally plug in your own endpoints.

---

## Table of contents

1. [Why this matters](#why-this-matters)
2. [Cryptographic threat model](#cryptographic-threat-model)
3. [Alignment with Solana's post-quantum roadmap](#alignment-with-solanas-post-quantum-roadmap)
4. [Cryptographic risk engine (exact scoring rules)](#cryptographic-risk-engine-exact-scoring-rules)
5. [Architecture](#architecture)
6. [RPC fallback design](#rpc-fallback-design)
7. [Verification against mainnet](#verification-against-mainnet)
8. [Local setup](#local-setup)
9. [Deployment (Vercel)](#deployment-vercel)
10. [Hackathon submission notes](#hackathon-submission-notes)
11. [Limitations](#limitations)

---

## Why this matters

On Dec 3, 2026 the Solana Foundation and Anza published Solana's post-quantum plan ([solana.com/news/solana-is-going-post-quantum](https://solana.com/news/solana-is-going-post-quantum)). It targets **post-quantum asset security on mainnet by March 31, 2027** and **post-quantum consensus by the end of 2027**. A 60+ member Post-Quantum Working Group (Anza, Firedancer, Blueshift, Circle, Coinbase, Fireblocks, Ledger, Mastercard, Helius, …) launched on Dec 9, 2026.

Migration only works if users, wallets and protocol teams know **which of their keys and authorities are exposed and which matter most**. Quantum Radar answers that for any account in a few seconds.

## Cryptographic threat model

| Concept | What the scanner does |
|---|---|
| **Ed25519 addresses are public keys.** A standard Solana address is the raw 32-byte compressed Ed25519 point. Bitcoin P2PKH hides the key behind `HASH160` until first spend; Solana has no such layer. Shor's algorithm on a CRQC recovers the private scalar from the address alone. | `isOffCurveAddress()` from `@solana/kit` (RFC 8032 point decompression). On-curve means a real key exists and is exposed. |
| **PDAs have no private key.** Program Derived Addresses are found by bumping seeds until `SHA-256(seeds‖program‖"ProgramDerivedAddress")` is *not* a valid point. There is nothing for Shor to recover. | Off-curve addresses score 0 at the key layer, and the scanner **follows the chain of control** to the program and authorities behind them. |
| **Not every on-curve address is a live key.** Program IDs, mints, stake and token accounts are often created from throwaway keypairs, but after creation that key authorizes nothing. Control lives in the account data. | On-curve addresses are only scored as exposed keys for System-owned accounts (wallets). Programs and mints score through their *authorities* (rule `K4`). |
| **Signing reveals nothing new.** In Bitcoin, the first spend reveals the pubkey. On Solana it was already public, so transaction history measures *liveness* (can the owner still migrate?), not extra exposure. | Rule `A1` (0 points, informational). Dormant high-value keys (`A2`) are flagged because they risk ending up "safe but frozen". |
| **No harvest-now-decrypt-later for signatures.** The signature threat is forgery, not decryption. Because keys are already public, there is **no warning period**: the day a CRQC exists, every exposed key with value or authority is a target, and public balances let attackers rank targets in advance. | Value at risk (SOL + SPL/Token-2022 positions, USD-priced) drives the largest weight for wallets. |
| **Authorities are the crown jewels.** Upgrade, mint, freeze, permanent-delegate, stake-withdraw and vote-withdraw authorities can rewrite code or move value for everyone downstream. | Each authority is resolved and classified: single Ed25519 key, multisig/DAO (Squads v3/v4, SPL Governance), or PDA. |
| **Supply-chain risk.** A token balance is only as safe as the token program's upgrade key, and a PDA vault only as safe as the program controlling it. | The owning/controlling program's upgrade authority is resolved for token accounts, mints, PDA vaults and program-owned data. |

## Alignment with Solana's post-quantum roadmap

> **Source note:** `solana.com` serves a Vercel bot-protection checkpoint (HTTP 429) to automated clients, so the primary article could not be machine-read during development. The roadmap facts below were cross-checked against the Foundation's plan as reported in [Helius' roadmap explainer](https://www.helius.dev/blog/solana-quantum-readiness) and [Solana Compass's Dec 14 update coverage](https://solanacompass.com/news/solana-post-quantum-update-squads-approves-a-mainnet-multisig-transaction-with-ml-dsa-44-and-falcon-512-signers). Both link and quote the official posts. Verify against the primary source before relying on any date.

| Roadmap element | How Quantum Radar uses it |
|---|---|
| **Phase 1: asset security on mainnet by Mar 31, 2027** | Countdown in the UI; dormant-funds rule `A2`; migration recommendations are framed around this deadline. |
| **PQ Key Registry (planned Q1 2027):** derive PQ keys from the existing seed, register a commitment signed by the current Ed25519 key, then switch only if needed. The address and funds stay put. | Primary recommendation for every exposed wallet. |
| **Ed25519-PoKoS:** a zero-knowledge proof of seed ownership that survives a curve break. It covers seed-derived keys only, not imported, MPC, embedded or HSM keys. | "Keep your seed phrase" recommendation, including the caveat for non-seed keys. |
| **Multiple PQ schemes:** Falcon-512 (FN-DSA), ML-DSA-44 (FIPS 204), SLH-DSA-128s (FIPS 205). | Named in recommendations; no single-scheme assumption. |
| **SIMD-0759: typed transaction signers** (proposal). PQ keys would authorize transactions and pay fees natively. | Explains why today's PQ smart accounts are application-level (outer transaction still Ed25519). |
| **Smart accounts:** Squads approved mainnet multisig transactions with ML-DSA-44 and Falcon-512 signers. | Recommended for high-value holdings (`V1 ≥ 25`) and for multisig-held authorities. |
| **Authorities flagged as highest-impact:** upgrade authority, stablecoin mint authority, stake withdraw authority, validator identity and vote keys. | Dedicated rules `P1`, `M1`, `ST1`, `VO1`, `VO2`. |
| **Phase 2: post-quantum consensus by the end of 2027** (hash-based voting replacing BLS/Ed25519 in consensus). | Validator identity rule `VO2` and stake/vote recommendations. |

## Cryptographic risk engine (exact scoring rules)

Source: [`src/lib/risk.ts`](src/lib/risk.ts). The rules are deterministic and additive. **Score = min(100, Σ points)**. Higher means more exposed.

**Tiers:** `CRITICAL ≥ 75` · `HIGH ≥ 50` · `ELEVATED ≥ 30` · `LOW ≥ 10` · `MINIMAL < 10`

**Value tier `VP`** (USD via Jupiter price API; SOL fallback when unpriced or on devnet):

| USD | SOL fallback | VP |
|---|---|---|
| ≥ $1M | ≥ 10,000 | 45 |
| ≥ $100k | ≥ 1,000 | 35 |
| ≥ $10k | ≥ 100 | 25 |
| ≥ $1k | ≥ 10 | 15 |
| ≥ $10 | ≥ 0.1 | 5 |

**Control factor** (how value is held): single Ed25519 key `1.0` · multisig/DAO `0.5` · PDA `0.35`.

### Key layer (every account)

| ID | Condition | Points |
|---|---|---|
| K1 | On-curve, System-owned (wallet) or has on-chain history | **+25** |
| K2 | On-curve, never seen on-chain | +10 |
| K3 | Off-curve (PDA): immune at the keypair level | 0 |
| K4 | On-curve, but not a key holder (program/mint/token/stake account address) | 0 |

### EOA wallets (on-curve, System-owned)

| ID | Condition | Points |
|---|---|---|
| V1 | Value held (SOL + all SPL/Token-2022 positions) | **+VP** |
| A1 | Confirmed signer in sampled recent transactions (liveness; adds no exposure) | 0 |
| A2 | VP ≥ 15 and no activity for > 365 days ("safe but frozen" risk) | +10 |
| A3 | ≥ 1,000 transactions (high-visibility target) | +5 |

### PDA vaults (off-curve, System-owned)

| ID | Condition | Points |
|---|---|---|
| V2 | Value held | round(VP × 0.5) |
| PV1 | Controller identified as a multisig (members are Ed25519 keys) | +10 |
| S3 | Controlling program upgradeable: Ed25519 / multisig / PDA authority | +20 / +10 / +8 |

The controller of a System-owned PDA is not recorded on-chain. The scanner samples the vault's recent transactions and checks whether a known multisig/governance program (Squads v3, Squads v4, SPL Governance) was invoked alongside it.

### SPL token accounts (Token & Token-2022)

| ID | Condition | Points |
|---|---|---|
| T1 | Owner is Ed25519 / multisig / PDA | +25 / +10 / +5 |
| V3 | Balance value | round(VP × control factor) |
| T2 | Active delegate is an Ed25519 key | +10 |
| S1 | Token program upgradeable: Ed25519 / other authority (immutable = 0) | +20 / +8 |

### Mints (Token & Token-2022, decoded with the official clients incl. extensions)

| ID | Condition | Points |
|---|---|---|
| M1 | Mint authority: Ed25519 / multisig / PDA / none | **+40** / +20 / +15 / 0 |
| M2 | Freeze authority: Ed25519 / other / none | +15 / +6 / 0 |
| M3 | Token-2022 `PermanentDelegate` (Ed25519 / other) | +25 / +10 |
| M3 | Token-2022 `TransferHook` authority, `PausableConfig` authority | +10 / +5 |
| M3 | Token-2022 `MintCloseAuthority` | +5 / +2 |
| V4 | Supply market value × (0.5 if mint auth is Ed25519, 0.3 if any other Ed25519 authority, 0.15 otherwise) | round(VP(supply) × f) |
| S1 | Token program upgrade authority (see above) | |

### Programs

| ID | Condition | Points |
|---|---|---|
| P1 | Upgrade authority: single Ed25519 key / multisig / PDA | **+60** / +30 / +25 |
| P2 | ≥ 1,000 referencing transactions / ≥ 100 | +15 / +8 |
| P3 | Immutable (BPF Loader 2, finalized Loader v4, or authority = None): nothing to steal, but nothing can be patched either | +5 |
| P4 | Builtin (native) program, upgraded via validator releases | 0 |

The program account (`u32 tag=2 | programdata`) and the **45-byte header** of ProgramData (`u32 tag=3 | u64 slot | Option<Pubkey>`) are decoded with Kit codecs (`getStructDecoder`, `getOptionDecoder`). The program ELF is never downloaded. Loader v4 state is decoded as well.

### Stake & vote accounts

| ID | Condition | Points |
|---|---|---|
| ST1 | Stake withdraw authority: Ed25519 / other | +25 / +8 |
| V5 | Staked lamports | round(VP × control factor) |
| ST2 / ST3 | Stake authority / active lockup custodian is Ed25519 | +5 / +5 |
| VO1 | Vote withdraw authority is Ed25519 | +30 |
| VO2 | Validator identity is Ed25519 (Phase 2 consensus migration) | +10 |
| V6 | Vote account lamports | round(VP × control factor) |

Stake state is decoded with `@solana-program/stake` (`fetchMaybeStakeStateAccount`).

### Program-owned data accounts (generic PDAs)

| ID | Condition | Points |
|---|---|---|
| S2 | Owner program upgradeable: Ed25519 / multisig / PDA | +20 / +10 / +8 |
| V7 | Lamports held | round(VP × 0.35) |

## Architecture

```
src/
├── app/
│   ├── api/scan/route.ts     GET /api/scan?address=&cluster= (validation, 60 s cache, per-IP rate limit)
│   ├── page.tsx              Landing page: hero, scanner, threat model, roadmap timeline
│   ├── layout.tsx / globals.css
├── components/
│   ├── scanner.tsx           Input, cluster switch, one-click presets, shareable ?address= deep links
│   ├── report-view.tsx       Score gauge, key classification, authority chain, scoring breakdown, playbook
│   └── countdown.tsx         Days to the Phase 1 deadline
└── lib/
    ├── rpc.ts                Kit RPC over a custom fallback RpcTransport
    ├── scanner.ts            Fact collection: classification, account decoding, authorities, value, activity
    ├── risk.ts               Deterministic scoring rules, summary, roadmap-mapped recommendations
    ├── pricing.ts            Best-effort USD pricing (Jupiter price API v3, no key)
    ├── constants.ts          Official program addresses (from @solana-program/*), labels, roadmap dates
    ├── samples.ts            One-click presets (verified on mainnet)
    └── types.ts
scripts/verify.ts             Runs the production pipeline against live accounts (npm run verify)
tests/engine.test.ts          Offline unit tests: curve classification, PDAs/ATAs, tiers (npm test)
docs/verification-output.txt  Captured live verification run
docs/X_THREAD.md              Launch thread for the hackathon submission
vercel.ts                     Vercel project config (framework preset)
```

**Scan pipeline (`scanAddress`)**

1. **Parse & classify.** `isAddress` → `address()` → `isOffCurveAddress()`.
2. **Fetch metadata in parallel.** `getAccountInfo` with a zero-length `dataSlice` (owner, lamports, executable, space) and `getSignaturesForAddress` (up to 1,000).
3. **Dispatch on owner program.** The owner is checked *before* any decoding, and all on-chain data is treated as untrusted:
   - System Program, on-curve → wallet. Off-curve → PDA vault, then controller detection.
   - Token / Token-2022 → size and `AccountType` checks, then `decodeMint` / `decodeToken` from the matching official client (Token-2022 extensions included).
   - BPF Upgradeable Loader / Loader v4 / BPF Loader 2 / Native Loader → program control via Kit codecs.
   - Stake → `@solana-program/stake`. Vote → `jsonParsed`.
   - Anything else → owner program's upgrade control (supply chain).
4. **Resolve each authority.** Curve check, owner lookup, multisig/governance detection. All lookups are cached per scan.
5. **Measure value.** SOL plus every SPL/Token-2022 position (`getTokenAccountsByOwner` for both programs), USD-priced in one batched call.
6. **Check liveness.** The 3 newest transactions are fetched with `jsonParsed` to test whether the address actually signed.
7. **Score.** `evaluateRisk()` returns findings, score, tier, summary and recommendations.

The app is **read-only**: no wallet connection, no signing, no keys.

## RPC fallback design

[`src/lib/rpc.ts`](src/lib/rpc.ts) plugs a custom `RpcTransport` into Kit's `createSolanaRpcFromTransport`. The rest of the code keeps the fully typed `rpc.method(...).send()` API, while every request gets:

- **Endpoint list.** `SOLANA_RPC_MAINNET` / `SOLANA_RPC_DEVNET` (comma-separated, highest priority), then the public endpoints `api.mainnet-beta.solana.com`, `solana-rpc.publicnode.com` and `api.devnet.solana.com`. Zero configuration required.
- **Per-request timeout** (12 s) via `AbortSignal.any([timeout, caller])`.
- **Retry with exponential backoff and jitter** on HTTP 408/425/429/5xx, network errors and JSON-RPC throttling codes (`-32005`, `-32429`, …), honouring `Retry-After` (capped at 3 s).
- **Circuit breaker.** A throttled endpoint is skipped for 15 s, and each call starts from the highest-priority *healthy* endpoint.
- **Capability fallthrough.** Providers differ: e.g. `solana-rpc.publicnode.com` blocks `getTokenAccountsByOwner` and prunes signature history. A deterministic JSON-RPC/HTTP error marks that endpoint *incapable for this call*, and the request moves to another provider (retrying throttled-but-capable ones after backoff) before surfacing a typed `SolanaError`.
- **Fidelity reporting.** If history, token or transaction calls were served by a fallback endpoint, the report carries a visible warning. Every report shows the serving endpoint (API keys redacted), total calls and the fallback count.
- **Graceful degradation.** Optional data (pricing, history, signer sampling, controller detection) never fails a scan. Missing pieces become warnings.
- **Server-side protection.** A 60 s in-memory result cache (`x-radar-cache: hit|miss`) and 20 scans/min per IP keep shared public endpoints healthy.

## Verification against mainnet

`npm run verify` runs the exact production pipeline against the presets. Captured output from Dec 14, 2026: [`docs/verification-output.txt`](docs/verification-output.txt).

| Preset | Address | Result | Key evidence |
|---|---|---|---|
| High-value wallet (EOA) | `9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM` | **75 CRITICAL** | On-curve, System-owned. ~9.0M SOL + 3,155 token positions ≈ $520M → V1 +45, K1 +25, A3 +5 (≥1,000 txs). |
| PDA vault (off-curve) | `CvQZZ23qYDWF2RUpxYJ8y9K4skmuvYEEjH7fK58jtipQ` | **13 LOW** | Off-curve, so no private key (K3). Controller auto-detected as **Squads v3 multisig**; Squads v3 program immutable (S3 0); PV1 +10 for Ed25519 member keys; V2 +3. |
| Upgradeable program | `JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4` (Jupiter v6) | **45 ELEVATED** | Upgrade authority = the Squads v3 vault PDA above (P1 +30, multisig) + ≥1,000 txs (P2 +15). Program ID is on-curve but holds no authority (K4). |
| Stablecoin mint | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` (USDC) | **78 CRITICAL** | Mint authority `BJE5…5ruG` and freeze authority `7dGb…Crar` are **single on-curve Ed25519 keys** (M1 +40, M2 +15). ~$7.95B supply (V4 +23). SPL Token program immutable (S1 0). |
| Immutable program | `TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA` (SPL Token) | **5 MINIMAL** | Owned by BPF Loader 2, so there is no upgrade authority (P3 +5). |

The same five results were reproduced against the **production deployment** (`/api/scan` on Vercel → `api.mainnet-beta.solana.com`, 0 fallbacks, no warnings).

Also verified:

- **Devnet.** SPL Token on devnet → `immutable-program`, 5 MINIMAL, via `api.devnet.solana.com`.
- **Fallback.** With `SOLANA_RPC_MAINNET="https://rpc.invalid.example,https://httpstat.us/429"`, the scan completed on a healthy public endpoint after 5 automatic fallbacks.
- **Input validation.** A malformed address → HTTP 400. A repeat scan within 60 s → `x-radar-cache: hit`.
- **Unit tests** (`npm test`, 8/8). 25 freshly generated Ed25519 keypairs are on-curve; PDAs and the USDC ATA of the sample wallet are off-curve; tier and value thresholds; authority classification.

> USD values move with markets, and the free public RPC can throttle. Scores can shift by a few points between runs (e.g. if history is unavailable, `A3` does not fire). The report always says when data was degraded.

## Local setup

Requirements: Node.js ≥ 22.

```bash
git clone https://github.com/0xcf02/solana-quantum-radar.git
cd solana-quantum-radar
npm install
cp .env.example .env.local   # optional: add your own RPC endpoints
npm run dev                  # http://localhost:3000
```

| Command | Purpose |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Production build (zero TypeScript / ESLint errors) |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Offline unit tests (`node:test` + `tsx`) |
| `npm run verify` | Live mainnet verification of the presets (`npm run verify -- <address> [devnet]` for any address) |

**API:** `GET /api/scan?address=<base58>&cluster=mainnet-beta|devnet` returns the full `ScanReport` JSON (see [`src/lib/types.ts`](src/lib/types.ts)).

## Deployment (Vercel)

Production: **https://solana-quantum-radar.vercel.app**. [`vercel.ts`](vercel.ts) pins the framework preset (`nextjs`) via `@vercel/config`, so CLI-created projects build correctly.

**Option A: CLI**

```bash
npm i -g vercel
vercel login
vercel link --yes --project solana-quantum-radar   # create/link the project
# optional, for full-fidelity history/token indexes:
vercel env add SOLANA_RPC_MAINNET production
vercel env add SOLANA_RPC_DEVNET production
vercel deploy --prod
```

**Option B: Dashboard**

1. Go to vercel.com/new and import `0xcf02/solana-quantum-radar`.
2. Framework preset: **Next.js** (auto-detected). Build command `npm run build`, Node.js 22+.
3. Optional: add the `SOLANA_RPC_MAINNET` / `SOLANA_RPC_DEVNET` environment variables.
4. Click **Deploy**. Every push to `main` redeploys.

The scan API runs on the default Node.js runtime (Fluid Compute). It needs no database and no secrets.

## Hackathon submission notes

- **Real problem.** Solana's address-equals-pubkey design means every funded wallet is already quantum-exposed. With a Mar 31, 2027 Phase 1 deadline, users and teams need a triage tool *now*.
- **Working end-to-end demo.** Five one-click mainnet presets cover an EOA, a PDA vault, an upgradeable program, a stablecoin mint and an immutable program. Any address works on mainnet or devnet, and every scan has a shareable URL (`/?address=…&cluster=…`).
- **Sound cryptography.**
  - Real curve-membership checks (RFC 8032 decompression via Kit), not address-format guesses.
  - The engine separates *on-curve keys with authority* from *on-curve addresses whose key is dead after creation* (programs, mints).
  - PDA immunity is followed through to the controlling program and multisig.
  - Signing history measures liveness, not extra exposure.
  - Authorities are classified across Token-2022 extensions, the BPF Upgradeable Loader, Loader v4, stake and vote.
- **Quality of execution.**
  - Modern Solana stack: `@solana/kit` and the official `@solana-program/*` clients, no legacy `web3.js`.
  - Typed codecs, a resilient RPC layer, and deterministic, documented scoring.
  - Unit tests plus a live verification script, and a clean `npm run build`.
- **Roadmap alignment.** Every recommendation maps to a roadmap element: PQ Key Registry, Ed25519-PoKoS, SIMD-0759, PQ smart accounts, Phase 1/Phase 2.

## Limitations

- **TVL.** The total value locked behind a program is not measured. `P2` uses transaction volume as a proxy for blast radius.
- **Multisig members.** Members are not enumerated. A multisig is scored as "Ed25519 members, raised attack cost".
- **Controller detection.** For System-owned PDAs, detection is heuristic (it samples the 3 most recent transactions).
- **Free public RPC.** It can throttle or prune history. Set your own endpoint for consistent results.
- **Roadmap source.** Roadmap details come from the Foundation's plan as quoted by secondary sources (see the source note above). Dates are targets, not commitments.
- **Not advice.** Scores are heuristic exposure indicators, not financial or security advice.

## License

MIT
