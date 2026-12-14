/**
 * Shared types for the Solana Quantum Radar scan pipeline.
 */

export type Cluster = "mainnet-beta" | "devnet";

/** How the address's own key material relates to Ed25519. */
export type KeyClass =
  /** 32 bytes decode to a valid Ed25519 curve point: the address IS a public key. */
  | "ed25519-pubkey"
  /** Off-curve (PDA or similar): no private key exists for this address. */
  | "off-curve";

export type AccountKind =
  | "not-found"
  | "system-wallet"
  | "spl-token-account"
  | "spl-mint"
  | "upgradeable-program"
  | "program-data"
  | "immutable-program"
  | "builtin-program"
  | "stake-account"
  | "vote-account"
  | "program-owned-data";

export type Severity = "critical" | "high" | "medium" | "low" | "info";

export type RiskTier = "CRITICAL" | "HIGH" | "ELEVATED" | "LOW" | "MINIMAL";

/** A privileged key that controls the scanned account (or the program behind it). */
export interface AuthorityInfo {
  /** Role, e.g. "Upgrade authority", "Mint authority", "Token owner". */
  role: string;
  address: string | null;
  keyClass: KeyClass | null;
  /** Owner program of the authority account itself, when it exists on-chain. */
  ownerProgram?: string | null;
  /** Human label for that owner program, e.g. "Squads v4 multisig". */
  ownerLabel?: string | null;
  /** Short interpretation for the UI. */
  note: string;
}

export interface Finding {
  id: string;
  severity: Severity;
  /** Points added to the exposure score. */
  points: number;
  title: string;
  detail: string;
}

export interface Recommendation {
  title: string;
  detail: string;
  /** Roadmap item this maps to, if any. */
  roadmapRef?: string;
}

export interface TokenHolding {
  mint: string;
  program: "spl-token" | "token-2022";
  uiAmount: number;
  decimals: number;
  usdValue: number | null;
}

export interface ActivityInfo {
  /** Number of signatures returned (capped at `cap`). */
  signatureCount: number;
  cap: number;
  capped: boolean;
  newestBlockTime: number | null;
  oldestBlockTime: number | null;
  /**
   * Whether the address appeared as a transaction signer in the sampled recent
   * transactions. null when not applicable (programs, PDAs) or not checked.
   */
  signedRecently: boolean | null;
  sampledTransactions: number;
}

export interface ValueAtRisk {
  sol: number;
  solUsd: number | null;
  tokenAccounts: number;
  nonZeroTokenPositions: number;
  topHoldings: TokenHolding[];
  totalUsd: number | null;
  priced: boolean;
}

export interface ProgramControl {
  programId: string;
  mode: "upgradeable" | "immutable" | "builtin" | "unknown";
  loader: string | null;
  upgradeAuthority: string | null;
  programDataAddress: string | null;
  lastDeploySlot: number | null;
}

export interface ScanDetails {
  /** Upgrade control of the scanned program, or of the program that owns the account. */
  programControl: ProgramControl | null;
  mint: { supply: number; decimals: number; supplyUsd: number | null; extensions: string[] } | null;
  tokenAccount: { mint: string; owner: string; uiAmount: number; state: string } | null;
  stake: { delegatedSol: number | null; voter: string | null } | null;
}

export interface ScanReport {
  details: ScanDetails;
  address: string;
  cluster: Cluster;
  scannedAt: string;
  slot: number | null;
  keyClass: KeyClass;
  kind: AccountKind;
  kindLabel: string;
  ownerProgram: string | null;
  ownerLabel: string | null;
  executable: boolean;
  lamports: number;
  dataSize: number | null;
  activity: ActivityInfo | null;
  value: ValueAtRisk | null;
  authorities: AuthorityInfo[];
  findings: Finding[];
  score: number;
  tier: RiskTier;
  summary: string;
  recommendations: Recommendation[];
  rpc: { endpoint: string; attempts: number; fallbacks: number };
  warnings: string[];
}
