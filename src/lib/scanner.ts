/**
 * On-chain fact collection, built on @solana/kit and the official
 * @solana-program/* clients. Everything here is read-only RPC; scoring lives in
 * ./risk.ts.
 *
 * All on-chain data is treated as untrusted: account owners are checked before
 * decoding, decoders are bounded by expected layouts, and decode failures
 * degrade to "unknown" instead of throwing.
 */
import {
  address as toAddress,
  fetchEncodedAccount,
  getAddressDecoder,
  getBase64Encoder,
  getOptionDecoder,
  getStructDecoder,
  getU32Decoder,
  getU64Decoder,
  isAddress,
  isOffCurveAddress,
  unwrapOption,
  type Address,
  type Signature,
} from "@solana/kit";
import { fetchMaybeStakeStateAccount } from "@solana-program/stake";
import { decodeMint as decodeMintV1, decodeToken as decodeTokenV1 } from "@solana-program/token";
import { decodeMint as decodeMint2022, decodeToken as decodeToken2022 } from "@solana-program/token-2022";
import { LAMPORTS_PER_SOL, MULTISIG_OWNERS, PROGRAMS, PROGRAM_LABELS, WSOL_MINT } from "./constants";
import { fetchUsdPrices } from "./pricing";
import { evaluateRisk } from "./risk";
import { createRadarRpc, redactEndpoint, type RadarRpc } from "./rpc";
import type {
  AccountKind,
  ActivityInfo,
  AuthorityInfo,
  Cluster,
  KeyClass,
  ProgramControl,
  ScanDetails,
  ScanReport,
  TokenHolding,
  ValueAtRisk,
} from "./types";

const SIGNATURE_CAP = 1000;
const SIGNER_SAMPLE = 3;
const ZERO_ADDRESS = PROGRAMS.SYSTEM; // 32 zero bytes == "1111…1111"

// ---------------------------------------------------------------------------
// Key classification — the core cryptographic test
// ---------------------------------------------------------------------------

export class InvalidAddressError extends Error {}

export function parseAddress(input: string): Address {
  const trimmed = input.trim();
  if (!isAddress(trimmed)) {
    throw new InvalidAddressError("Not a valid base58-encoded 32-byte Solana address.");
  }
  return toAddress(trimmed);
}

/**
 * Does this 32-byte string decompress to a point on edwards25519?
 *  - YES → it is a usable Ed25519 public key; a CRQC running Shor's algorithm
 *    could derive the private scalar from the address alone.
 *  - NO  → off-curve (PDAs are found by bumping a seed until the SHA-256 output
 *    is NOT a valid point), so no private key exists at all.
 * Uses Kit's `isOffCurveAddress`, which performs the RFC 8032 point decompression check.
 */
export function classifyKey(addr: string): KeyClass {
  return isOffCurveAddress(toAddress(addr)) ? "off-curve" : "ed25519-pubkey";
}

export function programLabel(id: string | null | undefined): string | null {
  if (!id) return null;
  return PROGRAM_LABELS[id] ?? null;
}

// ---------------------------------------------------------------------------
// Loader account layouts (bincode), decoded with Kit codecs
// ---------------------------------------------------------------------------

const b64 = getBase64Encoder();
const u32 = getU32Decoder();
/** UpgradeableLoaderState::Program { programdata_address } */
const programStateDecoder = getStructDecoder([
  ["tag", getU32Decoder()],
  ["programData", getAddressDecoder()],
]);
/** UpgradeableLoaderState::ProgramData { slot, upgrade_authority_address: Option<Pubkey> } */
const programDataHeaderDecoder = getStructDecoder([
  ["tag", getU32Decoder()],
  ["slot", getU64Decoder()],
  ["authority", getOptionDecoder(getAddressDecoder())],
]);
/** UpgradeableLoaderState::Buffer { authority_address: Option<Pubkey> } */
const bufferHeaderDecoder = getStructDecoder([
  ["tag", getU32Decoder()],
  ["authority", getOptionDecoder(getAddressDecoder())],
]);
/** LoaderV4State { slot, authority_address_or_next_version, status } */
const loaderV4Decoder = getStructDecoder([
  ["slot", getU64Decoder()],
  ["authority", getAddressDecoder()],
  ["status", getU64Decoder()],
]);

function bytesOf(data: unknown): Uint8Array {
  if (Array.isArray(data) && typeof data[0] === "string") {
    return new Uint8Array(b64.encode(data[0]));
  }
  return new Uint8Array(0);
}

async function getSlice(rpc: RadarRpc, addr: Address, length: number) {
  const res = await rpc
    .getAccountInfo(addr, { encoding: "base64", dataSlice: { offset: 0, length }, commitment: "confirmed" })
    .send();
  return { slot: Number(res.context.slot), account: res.value, bytes: bytesOf(res.value?.data) };
}

// ---------------------------------------------------------------------------
// Program upgrade control
// ---------------------------------------------------------------------------

async function resolveProgramControl(rpc: RadarRpc, programId: string): Promise<ProgramControl> {
  const base: ProgramControl = {
    programId,
    mode: "unknown",
    loader: null,
    upgradeAuthority: null,
    programDataAddress: null,
    lastDeploySlot: null,
  };
  try {
    const { account, bytes } = await getSlice(rpc, toAddress(programId), 48);
    if (!account) return base;
    const loader = account.owner as string;
    base.loader = loader;
    if (loader === PROGRAMS.NATIVE_LOADER) return { ...base, mode: "builtin" };
    if (loader === PROGRAMS.BPF_LOADER_2 || loader === PROGRAMS.BPF_LOADER_1) return { ...base, mode: "immutable" };
    if (loader === PROGRAMS.LOADER_V4 && bytes.length >= 48) {
      const st = loaderV4Decoder.decode(bytes);
      const finalized = st.status === 2n;
      return {
        ...base,
        lastDeploySlot: Number(st.slot),
        mode: finalized ? "immutable" : "upgradeable",
        upgradeAuthority: finalized ? null : st.authority,
      };
    }
    if (loader === PROGRAMS.BPF_UPGRADEABLE_LOADER && bytes.length >= 36 && u32.decode(bytes) === 2) {
      const { programData } = programStateDecoder.decode(bytes);
      // Only the 45-byte header — never download the program ELF.
      const pd = await getSlice(rpc, programData, 45);
      if (pd.bytes.length >= 13 && u32.decode(pd.bytes) === 3) {
        const hdr = programDataHeaderDecoder.decode(pd.bytes);
        const authority = unwrapOption(hdr.authority);
        return {
          ...base,
          programDataAddress: programData,
          lastDeploySlot: Number(hdr.slot),
          upgradeAuthority: authority,
          mode: authority ? "upgradeable" : "immutable",
        };
      }
      return { ...base, programDataAddress: programData };
    }
    return base;
  } catch {
    return base;
  }
}

// ---------------------------------------------------------------------------
// Controller detection for System-owned PDAs (e.g. Squads vaults)
// ---------------------------------------------------------------------------

/**
 * A System-owned off-curve account (like a Squads v4 vault) carries no on-chain
 * pointer to its controller. We sample its most recent transactions and check
 * whether a known multisig / governance program was invoked alongside it.
 */
async function detectController(rpc: RadarRpc, addr: Address): Promise<string | null> {
  try {
    const sigs = await rpc.getSignaturesForAddress(addr, { limit: 3, commitment: "confirmed" }).send();
    const txs = await Promise.all(
      sigs.slice(0, 3).map((s) =>
        rpc
          .getTransaction(s.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" })
          .send()
          .catch(() => null),
      ),
    );
    for (const tx of txs) {
      for (const k of tx?.transaction.message.accountKeys ?? []) {
        if (MULTISIG_OWNERS.has(k.pubkey)) return k.pubkey;
      }
    }
  } catch {
    // best effort
  }
  return null;
}

// ---------------------------------------------------------------------------
// Per-scan lookup cache
// ---------------------------------------------------------------------------

class Lookups {
  private ownerCache = new Map<string, Promise<string | null>>();
  private controlCache = new Map<string, Promise<ProgramControl>>();
  constructor(private rpc: RadarRpc) {}

  ownerOf(addr: string): Promise<string | null> {
    let p = this.ownerCache.get(addr);
    if (!p) {
      p = getSlice(this.rpc, toAddress(addr), 0)
        .then((r) => (r.account ? (r.account.owner as string) : null))
        .catch(() => null);
      this.ownerCache.set(addr, p);
    }
    return p;
  }

  private controllerCache = new Map<string, Promise<string | null>>();
  controllerOf(addr: string): Promise<string | null> {
    let p = this.controllerCache.get(addr);
    if (!p) {
      p = detectController(this.rpc, toAddress(addr));
      this.controllerCache.set(addr, p);
    }
    return p;
  }

  programControl(programId: string): Promise<ProgramControl> {
    let p = this.controlCache.get(programId);
    if (!p) {
      p = resolveProgramControl(this.rpc, programId);
      this.controlCache.set(programId, p);
    }
    return p;
  }

  async describeAuthority(role: string, addr: string | null, emptyNote: string): Promise<AuthorityInfo> {
    if (!addr || addr === ZERO_ADDRESS) {
      return { role, address: null, keyClass: null, note: emptyNote };
    }
    const keyClass = classifyKey(addr);
    if (keyClass === "ed25519-pubkey") {
      return {
        role,
        address: addr,
        keyClass,
        note: "Single Ed25519 key. Its public key is the address itself, so it is exposed to Shor's algorithm.",
      };
    }
    const owner = await this.ownerOf(addr);
    let controller: string | null = owner && MULTISIG_OWNERS.has(owner) ? owner : null;
    if (!controller && owner === PROGRAMS.SYSTEM) controller = await this.controllerOf(addr);
    const label = controller ? `${programLabel(controller)}${owner === PROGRAMS.SYSTEM ? " (vault PDA)" : ""}` : programLabel(owner);
    const isMultisig = controller !== null;
    return {
      role,
      address: addr,
      keyClass,
      ownerProgram: owner,
      ownerLabel: label,
      note: isMultisig
        ? `Off-curve account controlled by ${label}. Raises the attack cost, but every member/voter key is still Ed25519.`
        : owner === PROGRAMS.SYSTEM || owner === null
          ? "Off-curve PDA (no private key). Control is delegated to the program that derives it. Check that program's upgrade authority and signers."
          : `Off-curve PDA owned by ${label ?? owner}. No private key; control depends on that program's logic and upgrade authority.`,
    };
  }
}

// ---------------------------------------------------------------------------
// Value at risk
// ---------------------------------------------------------------------------

interface ParsedTokenInfo {
  mint?: string;
  tokenAmount?: { uiAmount: number | null; decimals: number };
}

async function collectTokenHoldings(rpc: RadarRpc, owner: Address) {
  const programs = [
    { id: toAddress(PROGRAMS.TOKEN), tag: "spl-token" as const },
    { id: toAddress(PROGRAMS.TOKEN_2022), tag: "token-2022" as const },
  ];
  const results = await Promise.all(
    programs.map((p) =>
      rpc
        .getTokenAccountsByOwner(owner, { programId: p.id }, { encoding: "jsonParsed", commitment: "confirmed" })
        .send()
        .then((r) => ({ tag: p.tag, accounts: r.value, ok: true }))
        .catch(() => ({ tag: p.tag, accounts: [], ok: false })),
    ),
  );
  const holdings: TokenHolding[] = [];
  let total = 0;
  for (const r of results) {
    for (const a of r.accounts) {
      total++;
      const info = (a.account.data as { parsed?: { info?: ParsedTokenInfo } }).parsed?.info;
      const ui = info?.tokenAmount?.uiAmount ?? 0;
      if (info?.mint && ui > 0) {
        holdings.push({
          mint: info.mint,
          program: r.tag,
          uiAmount: ui,
          decimals: info.tokenAmount?.decimals ?? 0,
          usdValue: null,
        });
      }
    }
  }
  return { holdings, totalAccounts: total, complete: results.every((r) => r.ok) };
}

async function buildValue(
  cluster: Cluster,
  lamports: number,
  holdings: TokenHolding[],
  tokenAccounts: number,
): Promise<ValueAtRisk> {
  const sol = lamports / LAMPORTS_PER_SOL;
  let prices = new Map<string, number>();
  if (cluster === "mainnet-beta") {
    // Price SOL plus the 49 largest positions by raw amount (one Jupiter call).
    const mints = [
      WSOL_MINT,
      ...holdings
        .slice()
        .sort((a, b) => b.uiAmount - a.uiAmount)
        .slice(0, 49)
        .map((h) => h.mint),
    ];
    prices = await fetchUsdPrices(mints);
  }
  const solPrice = prices.get(WSOL_MINT) ?? null;
  let total = solPrice !== null ? sol * solPrice : 0;
  for (const h of holdings) {
    const p = prices.get(h.mint);
    if (p !== undefined) {
      h.usdValue = h.uiAmount * p;
      total += h.usdValue;
    }
  }
  const top = holdings
    .slice()
    .sort((a, b) => (b.usdValue ?? -1) - (a.usdValue ?? -1) || b.uiAmount - a.uiAmount)
    .slice(0, 8);
  return {
    sol,
    solUsd: solPrice !== null ? sol * solPrice : null,
    tokenAccounts,
    nonZeroTokenPositions: holdings.length,
    topHoldings: top,
    totalUsd: solPrice !== null ? total : null,
    priced: solPrice !== null,
  };
}

// ---------------------------------------------------------------------------
// Activity
// ---------------------------------------------------------------------------

interface SigInfo {
  signature: Signature;
  blockTime: bigint | number | null;
}

async function collectActivity(
  rpc: RadarRpc,
  addr: string,
  sigs: readonly SigInfo[],
  checkSigner: boolean,
): Promise<ActivityInfo> {
  const toNum = (t: bigint | number | null | undefined) => (t === null || t === undefined ? null : Number(t));
  const activity: ActivityInfo = {
    signatureCount: sigs.length,
    cap: SIGNATURE_CAP,
    capped: sigs.length >= SIGNATURE_CAP,
    newestBlockTime: toNum(sigs[0]?.blockTime),
    oldestBlockTime: toNum(sigs[sigs.length - 1]?.blockTime),
    signedRecently: null,
    sampledTransactions: 0,
  };
  if (!checkSigner || sigs.length === 0) return activity;

  const txs = await Promise.all(
    sigs.slice(0, SIGNER_SAMPLE).map((s) =>
      rpc
        .getTransaction(s.signature, {
          encoding: "jsonParsed",
          maxSupportedTransactionVersion: 0,
          commitment: "confirmed",
        })
        .send()
        .catch(() => null),
    ),
  );
  let sampled = 0;
  let signed = false;
  for (const tx of txs) {
    if (!tx) continue;
    sampled++;
    if (tx.transaction.message.accountKeys.some((k) => k.pubkey === addr && k.signer)) signed = true;
  }
  activity.sampledTransactions = sampled;
  activity.signedRecently = sampled > 0 ? signed : null;
  return activity;
}

// ---------------------------------------------------------------------------
// Main entry
// ---------------------------------------------------------------------------

export interface ScanFacts
  extends Omit<ScanReport, "findings" | "score" | "tier" | "summary" | "recommendations" | "details"> {
  /** Upgrade control of the program that owns this account (supply-chain risk). */
  ownerProgramControl: ProgramControl | null;
  /** Upgrade control when the scanned address is itself a program / programdata. */
  selfProgramControl: ProgramControl | null;
  mint: ScanDetails["mint"];
  tokenAccount: ScanDetails["tokenAccount"];
  stake: ScanDetails["stake"];
  /** True when value is held by an off-curve account whose controller we cannot identify. */
  controllerUnknown: boolean;
}

export async function scanAddress(input: string, cluster: Cluster): Promise<ScanReport> {
  const addr = parseAddress(input);
  const keyClass = classifyKey(addr);
  const { rpc, stats } = createRadarRpc(cluster);
  const lookups = new Lookups(rpc);
  const warnings: string[] = [];

  const [meta, sigs] = await Promise.all([
    getSlice(rpc, addr, 0),
    rpc
      .getSignaturesForAddress(addr, { limit: SIGNATURE_CAP, commitment: "confirmed" })
      .send()
      // Heavy page failed (often throttling on free endpoints): retry with a lighter page.
      .catch(() => rpc.getSignaturesForAddress(addr, { limit: 100, commitment: "confirmed" }).send().then((s) => {
        warnings.push("Transaction history truncated to the latest 100 signatures (RPC throttled the full page).");
        return s;
      }))
      .catch((e: unknown) => {
        warnings.push(`Transaction history unavailable from RPC (${(e as Error)?.message?.slice(0, 120) ?? "unknown error"}).`);
        return null;
      }),
  ]);

  const acc = meta.account;
  const owner = acc ? (acc.owner as string) : null;
  const lamports = acc ? Number(acc.lamports) : 0;

  const facts: ScanFacts = {
    address: addr,
    cluster,
    scannedAt: new Date().toISOString(),
    slot: meta.slot,
    keyClass,
    kind: "not-found",
    kindLabel: "",
    ownerProgram: owner,
    ownerLabel: programLabel(owner),
    executable: acc?.executable ?? false,
    lamports,
    dataSize: acc?.space !== undefined ? Number(acc.space) : null,
    activity: null,
    value: null,
    authorities: [],
    rpc: { endpoint: "", attempts: 0, fallbacks: 0 },
    warnings,
    ownerProgramControl: null,
    selfProgramControl: null,
    mint: null,
    tokenAccount: null,
    stake: null,
    controllerUnknown: false,
  };

  let kind: AccountKind;
  let checkSigner = false;

  if (!acc) {
    // ---------------------------------------------------------------- unfunded
    kind = "not-found";
    facts.kindLabel =
      keyClass === "ed25519-pubkey"
        ? "Unfunded Ed25519 address (no account on-chain)"
        : "Off-curve address with no account";
    if (keyClass === "ed25519-pubkey") {
      checkSigner = true;
      const t = await collectTokenHoldings(rpc, addr);
      facts.value = await buildValue(cluster, 0, t.holdings, t.totalAccounts);
    }
  } else if (owner === PROGRAMS.SYSTEM && !acc.executable) {
    // ------------------------------------------------- wallet / PDA SOL vault
    kind = "system-wallet";
    const t = await collectTokenHoldings(rpc, addr);
    if (!t.complete) warnings.push("Token holdings may be incomplete (RPC error on token query).");
    facts.value = await buildValue(cluster, lamports, t.holdings, t.totalAccounts);
    if (keyClass === "ed25519-pubkey") {
      facts.kindLabel = "Wallet (Ed25519 keypair account)";
      checkSigner = true;
    } else {
      const controller = await lookups.controllerOf(addr);
      if (controller) {
        facts.kindLabel = `PDA vault controlled by ${programLabel(controller)}`;
        const ctl = await lookups.programControl(controller);
        facts.ownerProgramControl = ctl;
        facts.authorities.push(
          await lookups.describeAuthority(`${programLabel(controller)} program upgrade authority`, ctl.upgradeAuthority, ctl.mode === "immutable" ? "None. The controlling program is immutable." : "Unknown"),
        );
      } else {
        facts.kindLabel = "PDA vault (System-owned, off-curve)";
        facts.controllerUnknown = true;
      }
    }
  } else if (owner === PROGRAMS.TOKEN || owner === PROGRAMS.TOKEN_2022) {
    // ------------------------------------------------------- SPL / Token-2022
    const is2022 = owner === PROGRAMS.TOKEN_2022;
    const encoded = await fetchEncodedAccount(rpc, addr, { commitment: "confirmed" });
    facts.ownerProgramControl = await lookups.programControl(owner);
    const size = encoded.exists ? encoded.data.length : 0;
    // Legacy layouts: Mint = 82 bytes, Account = 165 bytes. Token-2022 appends an
    // AccountType byte at offset 165 (1 = Mint, 2 = Account) when extensions exist.
    const accountType = size > 165 ? encoded.exists && encoded.data[165] : null;
    const isMint = size === 82 || accountType === 1;
    const isTokenAccount = size === 165 || accountType === 2;

    if (encoded.exists && isMint) {
      kind = "spl-mint";
      facts.kindLabel = is2022 ? "Token-2022 mint" : "SPL token mint";
      const mint2022 = is2022 ? decodeMint2022(encoded).data : null;
      const mint = mint2022 ?? decodeMintV1(encoded).data;
      const decimals = mint.decimals;
      const supply = Number(mint.supply) / 10 ** decimals;
      let supplyUsd: number | null = null;
      if (cluster === "mainnet-beta") {
        const p = (await fetchUsdPrices([addr])).get(addr);
        if (p !== undefined) supplyUsd = supply * p;
      }
      const extensions: string[] = [];
      facts.authorities.push(
        await lookups.describeAuthority("Mint authority", unwrapOption(mint.mintAuthority), "None. Supply is permanently fixed."),
        await lookups.describeAuthority("Freeze authority", unwrapOption(mint.freezeAuthority), "None. Holders cannot be frozen."),
      );
      if (mint2022) {
        for (const ext of unwrapOption(mint2022.extensions) ?? []) {
          extensions.push(ext.__kind);
          if (ext.__kind === "PermanentDelegate") {
            facts.authorities.push(await lookups.describeAuthority("Permanent delegate (Token-2022)", ext.delegate, "None"));
          } else if (ext.__kind === "TransferHook") {
            facts.authorities.push(await lookups.describeAuthority("Transfer-hook authority (Token-2022)", ext.authority, "None"));
          } else if (ext.__kind === "MintCloseAuthority") {
            facts.authorities.push(await lookups.describeAuthority("Mint close authority (Token-2022)", ext.closeAuthority, "None"));
          } else if (ext.__kind === "PausableConfig") {
            facts.authorities.push(await lookups.describeAuthority("Pause authority (Token-2022)", unwrapOption(ext.authority), "None"));
          }
        }
      }
      facts.mint = { supply, decimals, supplyUsd, extensions };
    } else if (encoded.exists && isTokenAccount) {
      kind = "spl-token-account";
      facts.kindLabel = is2022 ? "Token-2022 account" : "SPL token account";
      const ta = is2022 ? decodeToken2022(encoded).data : decodeTokenV1(encoded).data;
      const decimals = await rpc
        .getTokenAccountBalance(addr, { commitment: "confirmed" })
        .send()
        .then((r) => r.value.decimals)
        .catch(() => 0);
      const ui = Number(ta.amount) / 10 ** decimals;
      facts.tokenAccount = { mint: ta.mint, owner: ta.owner, uiAmount: ui, state: String(ta.state) };
      facts.authorities.push(await lookups.describeAuthority("Token owner (transfer authority)", ta.owner, ""));
      const delegate = unwrapOption(ta.delegate);
      if (delegate) facts.authorities.push(await lookups.describeAuthority("Delegate", delegate, ""));
      const closeAuth = unwrapOption(ta.closeAuthority);
      if (closeAuth) facts.authorities.push(await lookups.describeAuthority("Close authority", closeAuth, ""));
      const holding: TokenHolding = {
        mint: ta.mint,
        program: is2022 ? "token-2022" : "spl-token",
        uiAmount: ui,
        decimals,
        usdValue: null,
      };
      facts.value = await buildValue(cluster, lamports, ui > 0 ? [holding] : [], 1);
    } else {
      kind = "program-owned-data";
      facts.kindLabel = `${is2022 ? "Token-2022" : "SPL Token"} program account (multisig or unknown layout)`;
    }
  } else if (
    owner === PROGRAMS.BPF_UPGRADEABLE_LOADER ||
    owner === PROGRAMS.LOADER_V4 ||
    owner === PROGRAMS.BPF_LOADER_2 ||
    owner === PROGRAMS.BPF_LOADER_1 ||
    owner === PROGRAMS.NATIVE_LOADER
  ) {
    // ------------------------------------------------------------- programs
    if (acc.executable || owner !== PROGRAMS.BPF_UPGRADEABLE_LOADER) {
      const ctl = await lookups.programControl(addr);
      facts.selfProgramControl = ctl;
      kind =
        ctl.mode === "builtin"
          ? "builtin-program"
          : ctl.mode === "upgradeable"
            ? "upgradeable-program"
            : "immutable-program";
      facts.kindLabel =
        ctl.mode === "builtin"
          ? "Builtin (native) program"
          : ctl.mode === "upgradeable"
            ? "Upgradeable program (BPF Upgradeable Loader)"
            : ctl.mode === "immutable"
              ? "Immutable program (no upgrade authority)"
              : "Program (loader state unreadable)";
      if (ctl.mode !== "builtin") {
        facts.authorities.push(
          await lookups.describeAuthority(
            "Upgrade authority",
            ctl.upgradeAuthority,
            "None. The program is immutable: no key to steal, but it also cannot be patched for post-quantum changes.",
          ),
        );
      }
    } else {
      // Non-executable account of the upgradeable loader: ProgramData or Buffer.
      kind = "program-data";
      const { bytes } = await getSlice(rpc, addr, 45);
      const tag = bytes.length >= 4 ? u32.decode(bytes) : -1;
      if (tag === 3 && bytes.length >= 13) {
        const hdr = programDataHeaderDecoder.decode(bytes);
        const authority = unwrapOption(hdr.authority);
        facts.kindLabel = "ProgramData (executable bytes of an upgradeable program)";
        facts.selfProgramControl = {
          programId: addr,
          mode: authority ? "upgradeable" : "immutable",
          loader: owner,
          upgradeAuthority: authority,
          programDataAddress: addr,
          lastDeploySlot: Number(hdr.slot),
        };
        facts.authorities.push(await lookups.describeAuthority("Upgrade authority", authority, "None. The program is immutable."));
      } else if (tag === 1 && bytes.length >= 5) {
        facts.kindLabel = "Program deploy buffer";
        const hdr = bufferHeaderDecoder.decode(bytes);
        facts.authorities.push(await lookups.describeAuthority("Buffer authority", unwrapOption(hdr.authority), "None"));
      } else {
        facts.kindLabel = "Upgradeable loader account";
      }
    }
  } else if (owner === PROGRAMS.STAKE) {
    // ---------------------------------------------------------------- stake
    kind = "stake-account";
    facts.kindLabel = "Stake account";
    const stake = await fetchMaybeStakeStateAccount(rpc, addr, { commitment: "confirmed" }).catch(() => null);
    const state = stake?.exists ? stake.data.state : null;
    if (state && (state.__kind === "Initialized" || state.__kind === "Stake")) {
      const metaFields = state.fields[0];
      if (state.__kind === "Stake") {
        const d = state.fields[1].delegation;
        facts.stake = { delegatedSol: Number(d.stake) / LAMPORTS_PER_SOL, voter: d.voterPubkey };
      } else {
        facts.stake = { delegatedSol: null, voter: null };
      }
      facts.authorities.push(
        await lookups.describeAuthority("Withdraw authority", metaFields.authorized.withdrawer, "None"),
        await lookups.describeAuthority("Stake authority", metaFields.authorized.staker, "None"),
      );
      const lockup = metaFields.lockup;
      if (lockup.custodian !== ZERO_ADDRESS && Number(lockup.unixTimestamp) * 1000 > Date.now()) {
        facts.authorities.push(await lookups.describeAuthority("Lockup custodian", lockup.custodian, "None"));
      }
    } else {
      warnings.push("Stake account state could not be decoded.");
    }
    facts.value = await buildValue(cluster, lamports, [], 0);
  } else if (owner === PROGRAMS.VOTE) {
    // ----------------------------------------------------------------- vote
    kind = "vote-account";
    facts.kindLabel = "Validator vote account";
    const parsed = await rpc
      .getAccountInfo(addr, { encoding: "jsonParsed", commitment: "confirmed" })
      .send()
      .catch(() => null);
    const info = ((parsed?.value?.data as { parsed?: { info?: unknown } } | undefined)?.parsed?.info ?? {}) as {
      nodePubkey?: string;
      authorizedWithdrawer?: string;
      authorizedVoters?: { authorizedVoter: string }[];
    };
    facts.authorities.push(
      await lookups.describeAuthority("Withdraw authority", info.authorizedWithdrawer ?? null, "None"),
      await lookups.describeAuthority("Validator identity", info.nodePubkey ?? null, "None"),
    );
    const voter = info.authorizedVoters?.[info.authorizedVoters.length - 1]?.authorizedVoter;
    if (voter) facts.authorities.push(await lookups.describeAuthority("Authorized voter", voter, "None"));
    facts.value = await buildValue(cluster, lamports, [], 0);
  } else {
    // -------------------------------------------- generic program-owned data
    kind = acc.executable ? "immutable-program" : "program-owned-data";
    facts.kindLabel = `Data account owned by ${programLabel(owner) ?? "a program"}`;
    if (owner) {
      const ctl = await lookups.programControl(owner);
      facts.ownerProgramControl = ctl;
      facts.authorities.push(
        await lookups.describeAuthority(
          "Owner program upgrade authority",
          ctl.upgradeAuthority,
          ctl.mode === "immutable"
            ? "None. The owner program is immutable."
            : ctl.mode === "builtin"
              ? "None. The owner is a builtin program (changes only via validator releases)."
              : "Unknown",
        ),
      );
    }
    facts.value = await buildValue(cluster, lamports, [], 0);
  }

  facts.kind = kind;

  // Supply chain: a mint/token account is only as safe as the token program's upgrade key.
  if ((kind === "spl-token-account" || kind === "spl-mint") && facts.ownerProgramControl) {
    const ctl = facts.ownerProgramControl;
    facts.authorities.push(
      await lookups.describeAuthority(
        `${programLabel(ctl.programId) ?? "Token program"} upgrade authority`,
        ctl.upgradeAuthority,
        ctl.mode === "immutable" ? "None. The token program is immutable." : "Unknown",
      ),
    );
  }

  if (sigs) {
    facts.activity = await collectActivity(rpc, addr, sigs, checkSigner);
  }

  const heavy = ["getSignaturesForAddress", "getTokenAccountsByOwner", "getTransaction"].filter((m) =>
    stats.fallbackMethods.has(m),
  );
  if (heavy.length > 0) {
    warnings.push(
      `Primary RPC was throttled; ${heavy.join(", ")} served by a fallback endpoint that may prune history or block token indexes. Re-scan shortly, or set SOLANA_RPC_MAINNET / SOLANA_RPC_DEVNET for full fidelity.`,
    );
  }

  facts.rpc = {
    endpoint: redactEndpoint(stats.endpoints[stats.preferred]),
    attempts: stats.attempts,
    fallbacks: stats.fallbacks,
  };

  return evaluateRisk(facts);
}
