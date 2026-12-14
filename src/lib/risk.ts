/**
 * Quantum Exposure scoring engine.
 *
 * Deterministic, additive rules. Each rule emits a Finding with the points it
 * contributes; the score is the capped sum (0–100, higher = more exposed).
 * The rules encode one idea: on Solana, an Ed25519 address IS its public key, so
 * exposure begins the moment an address exists. What varies is (1) whether the
 * key can still authorize anything, (2) how much value or power it controls, and
 * (3) whether control passes through off-curve PDAs, multisigs or upgradeable code.
 *
 * Scoring is documented 1:1 in README.md ("Cryptographic Risk Engine").
 */
import { ROADMAP } from "./constants";
import type { ScanFacts } from "./scanner";
import type { AuthorityInfo, Finding, Recommendation, RiskTier, ScanReport, Severity } from "./types";

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

type Control = "ed25519" | "multisig" | "pda" | "none";

export function controlOf(a: AuthorityInfo | undefined): Control {
  if (!a || !a.address) return "none";
  if (a.keyClass === "ed25519-pubkey") return "ed25519";
  if (a.ownerLabel && /multisig|governance/i.test(a.ownerLabel)) return "multisig";
  return "pda";
}

/** Value tier points. USD when priced; SOL-denominated fallback otherwise. */
export function valuePoints(usd: number | null, sol: number): number {
  if (usd !== null) {
    if (usd >= 1_000_000) return 45;
    if (usd >= 100_000) return 35;
    if (usd >= 10_000) return 25;
    if (usd >= 1_000) return 15;
    if (usd >= 10) return 5;
    return 0;
  }
  if (sol >= 10_000) return 45;
  if (sol >= 1_000) return 35;
  if (sol >= 100) return 25;
  if (sol >= 10) return 15;
  if (sol >= 0.1) return 5;
  return 0;
}

const CONTROL_FACTOR: Record<Control, number> = { ed25519: 1, multisig: 0.5, pda: 0.35, none: 0 };

function sevFor(points: number): Severity {
  if (points >= 35) return "critical";
  if (points >= 20) return "high";
  if (points >= 10) return "medium";
  if (points > 0) return "low";
  return "info";
}

export function tierFor(score: number): RiskTier {
  if (score >= 75) return "CRITICAL";
  if (score >= 50) return "HIGH";
  if (score >= 30) return "ELEVATED";
  if (score >= 10) return "LOW";
  return "MINIMAL";
}

const fmtUsd = (n: number) =>
  n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}k` : `$${n.toFixed(2)}`;
const fmtSol = (n: number) => `${n.toLocaleString("en-US", { maximumFractionDigits: 4 })} SOL`;

function valueLabel(f: ScanFacts): string {
  const v = f.value;
  if (!v) return "unknown value";
  if (v.totalUsd !== null) return `${fmtUsd(v.totalUsd)} (${fmtSol(v.sol)} + ${v.nonZeroTokenPositions} token position(s))`;
  return `${fmtSol(v.sol)} + ${v.nonZeroTokenPositions} token position(s), unpriced`;
}

function authority(f: ScanFacts, role: RegExp): AuthorityInfo | undefined {
  return f.authorities.find((a) => role.test(a.role));
}

// ---------------------------------------------------------------------------
// Rule evaluation
// ---------------------------------------------------------------------------

export function evaluateRisk(f: ScanFacts): ScanReport {
  const findings: Finding[] = [];
  const recs: Recommendation[] = [];
  const add = (id: string, points: number, title: string, detail: string, severity?: Severity) =>
    findings.push({ id, points, title, detail, severity: severity ?? sevFor(points) });
  const rec = (title: string, detail: string, roadmapRef?: string) => {
    if (!recs.some((r) => r.title === title)) recs.push({ title, detail, roadmapRef });
  };

  const onCurve = f.keyClass === "ed25519-pubkey";
  const usd = f.value?.totalUsd ?? null;
  const sol = f.value?.sol ?? 0;
  const vp = valuePoints(usd, sol);
  const act = f.activity;
  const ageDays = act?.newestBlockTime ? (Date.now() / 1000 - act.newestBlockTime) / 86_400 : null;

  // ----- K: the address's own key ---------------------------------------
  const isKeyHolder = f.kind === "system-wallet" || f.kind === "not-found";
  if (onCurve && isKeyHolder) {
    const seen = f.kind === "system-wallet" || (act?.signatureCount ?? 0) > 0;
    if (seen) {
      add(
        "K1",
        25,
        "Ed25519 public key is exposed on-chain",
        "This address is a valid point on edwards25519, so the address is the raw public key. Unlike Bitcoin P2PKH (key hidden behind HASH160 until first spend), nothing hides it: a CRQC running Shor's algorithm could derive the private key from the address alone.",
        "high",
      );
    } else {
      add(
        "K2",
        10,
        "Ed25519 public key (not yet seen on-chain)",
        "On-curve address with no account and no history. The key is still public to anyone who has the address, so exposure starts the moment it is shared.",
      );
    }
  } else if (onCurve) {
    add(
      "K4",
      0,
      "Address is on-curve, but its key holds no authority",
      `For a ${f.kindLabel.toLowerCase()}, the keypair used to create the address cannot authorize anything after creation. Control lives in the account's data (authorities below), so the address key itself is not the attack surface.`,
      "info",
    );
  } else {
    add(
      "K3",
      0,
      "Off-curve address (PDA): immune at the keypair level",
      "The 32 bytes are not a valid Ed25519 point, so no private key exists and Shor's algorithm has nothing to recover. Risk is inherited from whoever controls the account: the owning program's upgrade authority and any signer keys.",
      "info",
    );
  }

  // ----- Wallet-style value & activity ------------------------------------
  if (isKeyHolder && onCurve) {
    if (vp > 0) {
      add("V1", vp, `Value at risk: ${valueLabel(f)}`, "Assets directly controlled by this exposed Ed25519 key. Public balances let an attacker rank targets before any quantum capability exists.");
    } else {
      add("V0", 0, "No material value held", "The key is exposed, but holds little or no SOL/SPL value today.", "info");
    }
    if (act?.signedRecently) {
      add(
        "A1",
        0,
        "Active signer: signing reveals nothing new",
        `Confirmed as a transaction signer in ${act.sampledTransactions} recent transaction(s). On Solana, signing does not add exposure (the public key was already the address), but an active key means the owner can still migrate.`,
        "info",
      );
    }
    if (vp >= 15 && ageDays !== null && ageDays > 365) {
      add(
        "A2",
        10,
        `Dormant for ${Math.floor(ageDays)} days with material value`,
        "If the holder misses the migration window, these funds may end up 'safe but frozen' when Ed25519 is disabled, recoverable only with a seed-ownership proof (Ed25519-PoKoS) or not at all for imported or MPC keys.",
      );
    }
    if (act?.capped) {
      add("A3", 5, "High-visibility address", `≥${act.cap} transactions on record. Heavily used addresses are trivially enumerable target lists for a future attacker.`);
    }
  }

  // ----- PDA SOL vaults ---------------------------------------------------
  if (f.kind === "system-wallet" && !onCurve) {
    const p = Math.round(vp * 0.5);
    add(
      "V2",
      p,
      `PDA-held value: ${valueLabel(f)}`,
      f.controllerUnknown
        ? "Value sits in an off-curve account, so no key can be stolen for this address directly. It moves only through the program that derives the PDA, whose upgrade authority and signer set we cannot attribute from this account alone."
        : `Value sits in an off-curve vault controlled by ${f.kindLabel.replace(/^PDA vault controlled by /, "")}. No key can be stolen for the vault itself, but its members' Ed25519 keys can approve withdrawals once a threshold is recovered.`,
      p > 0 ? "medium" : "info",
    );
    const ctl = f.ownerProgramControl;
    if (ctl) {
      const c = controlOf(authority(f, /program upgrade authority/));
      if (ctl.mode === "upgradeable") {
        const sp = { ed25519: 20, multisig: 10, pda: 8, none: 0 }[c];
        add("S3", sp, `Controlling program is upgradeable (${c === "ed25519" ? "single Ed25519 key" : c})`, "The vault is only as safe as the key that can replace its controlling program's code.");
      } else if (ctl.mode === "immutable") {
        add("S3", 0, "Controlling program is immutable", "No upgrade key exists for the program that controls this vault.", "info");
      }
    }
    if (!f.controllerUnknown) {
      add("PV1", 10, "Multisig member keys are Ed25519", "The off-curve vault removes the single-key risk, but each multisig member is still an exposed Ed25519 public key today.");
    }
  }

  // ----- SPL token account -----------------------------------------------
  if (f.kind === "spl-token-account") {
    const ownerAuth = authority(f, /^Token owner/);
    const c = controlOf(ownerAuth);
    if (c === "ed25519") add("T1", 25, "Token owner is a single Ed25519 key", "Whoever derives the owner's private key can transfer this balance. The token account's own address (often an off-curve ATA) offers no protection.", "high");
    else if (c === "multisig") add("T1", 10, "Token owner is a multisig", "Raises attack cost, but member keys are still Ed25519.");
    else if (c === "pda") add("T1", 5, "Token owner is a PDA", "No private key, so control is inherited from the owning program's logic and upgrade authority.");
    const p = Math.round(vp * CONTROL_FACTOR[c]);
    if (p > 0) add("V3", p, `Token value controlled: ${valueLabel(f)}`, "Balance reachable by the owner authority above.");
    const delegate = authority(f, /^Delegate/);
    if (controlOf(delegate) === "ed25519") add("T2", 10, "Active Ed25519 delegate", "A delegate key can move the approved amount without the owner.");
  }

  // ----- SPL mint ----------------------------------------------------------
  if (f.kind === "spl-mint") {
    const mintC = controlOf(authority(f, /^Mint authority/));
    const freezeC = controlOf(authority(f, /^Freeze authority/));
    const mintPts = { ed25519: 40, multisig: 20, pda: 15, none: 0 }[mintC];
    add(
      "M1",
      mintPts,
      mintC === "none" ? "No mint authority: supply is fixed" : `Mint authority: ${mintC === "ed25519" ? "single Ed25519 key" : mintC === "multisig" ? "multisig" : "PDA"}`,
      mintC === "ed25519"
        ? "A recovered mint key can print unlimited supply, which dilutes every holder at once. Helius ranks stablecoin mint authority among the highest-impact keys on Solana."
        : mintC === "none"
          ? "No key can inflate supply."
          : "Raises the bar, but the controlling members or program are still Ed25519-based today.",
      mintC === "none" ? "info" : undefined,
    );
    const freezePts = { ed25519: 15, multisig: 6, pda: 6, none: 0 }[freezeC];
    add(
      "M2",
      freezePts,
      freezeC === "none" ? "No freeze authority" : `Freeze authority: ${freezeC === "ed25519" ? "single Ed25519 key" : freezeC}`,
      freezeC === "none" ? "Holders cannot be frozen." : "A compromised freeze key can freeze any holder's account (censorship / ransom vector).",
      freezeC === "none" ? "info" : undefined,
    );
    const ext: [RegExp, string, number, number][] = [
      [/^Permanent delegate/, "Permanent delegate can move or burn ANY holder's tokens", 25, 10],
      [/^Transfer-hook authority/, "Transfer-hook authority can swap transfer logic", 10, 5],
      [/^Pause authority/, "Pause authority can halt all transfers", 10, 5],
      [/^Mint close authority/, "Mint close authority", 5, 2],
    ];
    for (const [re, title, edPts, otherPts] of ext) {
      const a = authority(f, re);
      const c = controlOf(a);
      if (c === "none") continue;
      add(`M3-${title.slice(0, 8)}`, c === "ed25519" ? edPts : otherPts, `${title} (${c === "ed25519" ? "Ed25519 key" : c})`, "Token-2022 extension authority, the same key-exposure logic as mint authority.");
    }
    const anyEd = f.authorities.some((a) => a.keyClass === "ed25519-pubkey" && !/upgrade authority/i.test(a.role));
    const factor = mintC === "ed25519" ? 0.5 : anyEd ? 0.3 : mintC !== "none" || freezeC !== "none" ? 0.15 : 0;
    if (f.mint?.supplyUsd != null && factor > 0) {
      const p = Math.round(valuePoints(f.mint.supplyUsd, 0) * factor);
      if (p > 0) add("V4", p, `Systemic value: ${fmtUsd(f.mint.supplyUsd)} circulating`, "Market value of the supply governed by the privileged keys above.");
    }
  }

  // ----- Supply chain: token program -------------------------------------
  if ((f.kind === "spl-mint" || f.kind === "spl-token-account") && f.ownerProgramControl) {
    const ctl = f.ownerProgramControl;
    const a = authority(f, /Token.*upgrade authority/);
    const c = controlOf(a);
    if (ctl.mode === "upgradeable") {
      const p = { ed25519: 20, multisig: 8, pda: 8, none: 0 }[c];
      add("S1", p, `Token program is upgradeable (${c === "ed25519" ? "single Ed25519 key" : c})`, "Supply-chain risk: every balance under this token program depends on the program's upgrade key, as Helius' roadmap explainer notes.");
    } else if (ctl.mode === "immutable") {
      add("S1", 0, "Token program is immutable", "No upgrade key exists, so there is no supply-chain key to steal.", "info");
    }
  }

  // ----- Programs ----------------------------------------------------------
  if (f.kind === "upgradeable-program" || f.kind === "program-data") {
    const c = controlOf(authority(f, /^Upgrade authority/));
    if (f.selfProgramControl?.mode === "immutable") {
      add("P3", 5, "Immutable program", "No upgrade key to steal. But immutable code cannot be migrated either: if it verifies Ed25519 signatures itself (ed25519 precompile, passkeys, bridges), that logic is frozen.", "low");
    } else {
      const p = { ed25519: 60, multisig: 30, pda: 25, none: 0 }[c];
      add(
        "P1",
        p,
        c === "ed25519" ? "Upgrade authority is a single Ed25519 key" : c === "multisig" ? "Upgrade authority is a multisig" : "Upgrade authority is a PDA / governance account",
        c === "ed25519"
          ? "One recovered private key can replace this program's code and drain every account it controls. Helius' roadmap explainer ranks upgrade authority as the top-risk key class, comparable to a CA root key."
          : "Better than a single key, but every multisig member and DAO voter key is still Ed25519 today. The program's code can be replaced if enough member keys are recovered.",
      );
    }
    if (act?.capped) add("P2", 15, "Heavily used program: large blast radius", `≥${act.cap} recent transactions reference this program. Total value locked is not measured, but usage indicates broad dependency.`);
    else if ((act?.signatureCount ?? 0) >= 100) add("P2", 8, "Actively used program", `${act!.signatureCount} recent transactions reference this program.`);
  }
  if (f.kind === "immutable-program") {
    add("P3", 5, "Immutable program", "No upgrade key to steal, but this code cannot be patched for post-quantum changes. Logic that verifies Ed25519 itself stays frozen.", "low");
  }
  if (f.kind === "builtin-program") {
    add("P4", 0, "Builtin program", "Upgraded only through validator releases and feature gates, which is the path covered by the roadmap's protocol phases.", "info");
  }

  // ----- Stake & vote -------------------------------------------------------
  if (f.kind === "stake-account") {
    const c = controlOf(authority(f, /^Withdraw authority/));
    if (c === "ed25519") add("ST1", 25, "Stake withdraw authority is a single Ed25519 key", "Helius lists stake withdraw authority among the highest-impact keys. It can empty this stake account.", "high");
    else if (c !== "none") add("ST1", 8, `Stake withdraw authority is a ${c}`, "No single key, but control is inherited from members or the program.");
    const p = Math.round(vp * CONTROL_FACTOR[c]);
    if (p > 0) add("V5", p, `Staked value controlled: ${valueLabel(f)}`, "Lamports reachable by the withdraw authority.");
    if (controlOf(authority(f, /^Stake authority/)) === "ed25519") add("ST2", 5, "Stake authority is an Ed25519 key", "Can redelegate or deactivate stake.");
    if (controlOf(authority(f, /^Lockup custodian/)) === "ed25519") add("ST3", 5, "Active lockup custodian is an Ed25519 key", "Can bypass the lockup.");
  }
  if (f.kind === "vote-account") {
    const wc = controlOf(authority(f, /^Withdraw authority/));
    if (wc === "ed25519") add("VO1", 30, "Vote withdraw authority is a single Ed25519 key", "Controls commission and the vote account's lamports.", "high");
    if (controlOf(authority(f, /^Validator identity/)) === "ed25519")
      add("VO2", 10, "Validator identity is Ed25519", `Signs blocks, shreds and gossip. Covered by the roadmap's Phase 2 consensus migration (${ROADMAP.phase2Consensus}).`);
    const p = Math.round(vp * CONTROL_FACTOR[wc]);
    if (p > 0) add("V6", p, `Vote account value: ${valueLabel(f)}`, "Lamports reachable by the withdraw authority.");
  }

  // ----- Generic program-owned data (supply chain) ------------------------
  if (f.kind === "program-owned-data") {
    const ctl = f.ownerProgramControl;
    const c = controlOf(authority(f, /^Owner program upgrade authority/));
    if (ctl?.mode === "upgradeable") {
      const p = { ed25519: 20, multisig: 10, pda: 8, none: 0 }[c];
      add("S2", p, `Owner program is upgradeable (${c === "ed25519" ? "single Ed25519 key" : c})`, "This account's rules are only as strong as the key that can replace its program's code.");
    } else if (ctl?.mode === "immutable" || ctl?.mode === "builtin") {
      add("S2", 0, `Owner program is ${ctl.mode}`, "No upgrade key exists for the program that governs this account.", "info");
    }
    const p = Math.round(vp * 0.35);
    if (p > 0) add("V7", p, `Lamports held: ${valueLabel(f)}`, "Value movable only through the owning program's logic.");
  }

  // ---------------------------------------------------------------------------
  // Score
  // ---------------------------------------------------------------------------
  const score = Math.min(100, findings.reduce((s, x) => s + x.points, 0));
  const tier = tierFor(score);

  // ---------------------------------------------------------------------------
  // Recommendations, mapped to Solana's post-quantum roadmap
  // ---------------------------------------------------------------------------
  if (isKeyHolder && onCurve) {
    rec(
      "Keep your seed phrase. It is your post-quantum lifeline.",
      "The roadmap's fallback, Ed25519-PoKoS, proves ownership of the seed in zero knowledge, and that proof still holds after the curve breaks. It covers seed-derived keys only. Imported raw keys, embedded or MPC wallets, and HSM keys need another path.",
      "Phase 1 · Ed25519-PoKoS",
    );
    rec(
      "Register post-quantum keys when your wallet supports it",
      `The planned PQ Key Registry (${ROADMAP.pqKeyRegistry}) lets you derive PQ keys (e.g. Falcon-512, ML-DSA-44, SLH-DSA) from your existing seed and register a commitment with your current Ed25519 key. The address and funds stay where they are.`,
      `Phase 1 · asset security by ${ROADMAP.phase1AssetSecurity}`,
    );
    if (vp >= 25) {
      rec(
        "Consider a PQ smart account for high-value holdings now",
        "Squads has approved mainnet multisig transactions with ML-DSA-44 and Falcon-512 signers. These are application-level protections: the outer transaction is still Ed25519-signed until SIMD-0759 (typed transaction signers) lands.",
        "Early adopters · SIMD-0759",
      );
    }
    if (findings.some((x) => x.id === "A2")) {
      rec(
        "Migrate dormant funds before the deadline",
        `Move funds to a wallet you actively control, or register PQ keys, before ${ROADMAP.phase1AssetSecurity}. Unmigrated accounts risk being 'safe but frozen'.`,
        "Phase 1",
      );
    }
  }
  if (f.kind === "upgradeable-program" || f.kind === "program-data") {
    const c = controlOf(authority(f, /^Upgrade authority/));
    if (c === "ed25519") {
      rec(
        "Move the upgrade authority off a single Ed25519 key",
        "Transfer it to a multisig today (BPF Upgradeable Loader SetAuthority), and add post-quantum signers (ML-DSA-44 / Falcon-512) as they reach production. Register PQ keys for the authority early.",
        "Phase 1 · authorities",
      );
      rec("Ask whether the program still needs to be upgradeable", "Mature programs can drop the upgrade authority entirely (set it to None). That removes the key, but also any future PQ patch path, so decide deliberately.");
    } else if (c !== "none") {
      rec(
        "Audit the key types behind your multisig / DAO",
        "Every member or voter is an Ed25519 key today. Plan to rotate members to PQ signers (Squads ML-DSA-44 / Falcon-512) and keep the threshold high.",
        "Phase 1 · authorities",
      );
    }
  }
  if (f.kind === "immutable-program" || (f.kind === "upgradeable-program" && f.selfProgramControl?.mode === "immutable")) {
    rec("Review signature verification inside the program", "If the program verifies Ed25519 (precompile, passkeys, bridges, BN254 Groth16), immutable code cannot be migrated. Users may need to move to a redeployed version.");
  }
  if (f.kind === "spl-mint") {
    rec(
      "Harden mint, freeze and extension authorities",
      "Move privileged token authorities to a multisig or governance PDA, register PQ keys for them early, and revoke what you don't need (e.g. a freeze authority on a fixed-supply token). Issuers can coordinate through the Solana Post-Quantum Working Group.",
      "Phase 1 · authorities",
    );
  }
  if (!onCurve || f.kind === "spl-token-account" || f.kind === "program-owned-data") {
    rec(
      "Follow the chain of control",
      "Off-curve PDAs have no key to steal, but the program that controls them does. Scan the owning program (and any owner/authority listed above) to see the real exposure.",
    );
  }
  if (f.kind === "stake-account" || f.kind === "vote-account") {
    rec(
      "Keep withdraw authorities cold and plan PQ rotation",
      `Withdraw authorities move funds; validator identity and vote keys move to post-quantum consensus in Phase 2 (${ROADMAP.phase2Consensus}).`,
      "Phase 2 · consensus",
    );
  }
  rec(
    "Track the roadmap",
    `Solana's plan targets post-quantum asset security on mainnet by ${ROADMAP.phase1AssetSecurity} and post-quantum consensus by the end of 2027. Follow SIMD-0759 (typed transaction signers) and the Post-Quantum Working Group.`,
    ROADMAP.primarySource,
  );

  // ---------------------------------------------------------------------------
  // Summary
  // ---------------------------------------------------------------------------
  const top = findings.filter((x) => x.points > 0).sort((a, b) => b.points - a.points)[0];
  const keyPhrase = onCurve
    ? isKeyHolder
      ? "an Ed25519 public key exposed on-chain"
      : "an on-curve address whose key holds no post-creation authority"
    : "an off-curve address (no private key)";
  const summary = `${f.kindLabel}: ${keyPhrase}. Quantum Exposure ${score}/100 (${tier})${top ? `, driven by "${top.title}"` : ""}.`;

  const { ownerProgramControl: _o, selfProgramControl: _s, mint: _m, tokenAccount: _t, stake: _st, controllerUnknown: _c, ...base } = f;
  void _o; void _s; void _m; void _t; void _st; void _c;
  return {
    ...base,
    findings: findings.sort((a, b) => b.points - a.points),
    score,
    tier,
    summary,
    recommendations: recs,
    details: {
      programControl: f.selfProgramControl ?? f.ownerProgramControl,
      mint: f.mint,
      tokenAccount: f.tokenAccount,
      stake: f.stake,
    },
  };
}
