/**
 * Well-known program IDs and labels used by the risk engine.
 * Official program addresses come from the @solana-program/* clients.
 */
import { LOADER_V3_PROGRAM_ADDRESS } from "@solana-program/loader-v3";
import { STAKE_PROGRAM_ADDRESS } from "@solana-program/stake";
import { SYSTEM_PROGRAM_ADDRESS } from "@solana-program/system";
import { ASSOCIATED_TOKEN_PROGRAM_ADDRESS, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { TOKEN_2022_PROGRAM_ADDRESS } from "@solana-program/token-2022";

export const PROGRAMS = {
  SYSTEM: SYSTEM_PROGRAM_ADDRESS as string,
  TOKEN: TOKEN_PROGRAM_ADDRESS as string,
  TOKEN_2022: TOKEN_2022_PROGRAM_ADDRESS as string,
  BPF_UPGRADEABLE_LOADER: LOADER_V3_PROGRAM_ADDRESS as string,
  BPF_LOADER_2: "BPFLoader2111111111111111111111111111111111",
  BPF_LOADER_1: "BPFLoader1111111111111111111111111111111111",
  LOADER_V4: "LoaderV411111111111111111111111111111111111",
  NATIVE_LOADER: "NativeLoader1111111111111111111111111111111",
  STAKE: STAKE_PROGRAM_ADDRESS as string,
  VOTE: "Vote111111111111111111111111111111111111111",
  ATA: ASSOCIATED_TOKEN_PROGRAM_ADDRESS as string,
  SQUADS_V4: "SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf",
  SQUADS_V3: "SMPLecH534NA9acpos4G6x7uf3LWbCAwZQE9e8ZekMu",
  SPL_GOVERNANCE: "GovER5Lthms3bLBqWub97yVrMmEogzX7xNjdXpPPCVZw",
} as const;

export const WSOL_MINT = "So11111111111111111111111111111111111111112";

/** Labels for programs a user is likely to see as an owner. */
export const PROGRAM_LABELS: Record<string, string> = {
  [PROGRAMS.SYSTEM]: "System Program",
  [PROGRAMS.TOKEN]: "SPL Token Program",
  [PROGRAMS.TOKEN_2022]: "SPL Token-2022 Program",
  [PROGRAMS.BPF_UPGRADEABLE_LOADER]: "BPF Upgradeable Loader",
  [PROGRAMS.BPF_LOADER_2]: "BPF Loader 2 (immutable)",
  [PROGRAMS.BPF_LOADER_1]: "BPF Loader 1 (deprecated, immutable)",
  [PROGRAMS.LOADER_V4]: "Loader v4",
  [PROGRAMS.NATIVE_LOADER]: "Native Loader (builtin)",
  [PROGRAMS.STAKE]: "Stake Program",
  [PROGRAMS.VOTE]: "Vote Program",
  [PROGRAMS.ATA]: "Associated Token Account Program",
  [PROGRAMS.SQUADS_V4]: "Squads v4 multisig",
  [PROGRAMS.SQUADS_V3]: "Squads v3 multisig",
  [PROGRAMS.SPL_GOVERNANCE]: "SPL Governance (Realms DAO)",
  JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4: "Jupiter Aggregator v6",
  whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc: "Orca Whirlpools",
  "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8": "Raydium AMM v4",
  MarBmsSgKXdrN1egZf5sqe1TMai9K1rChYNDJgjq7aD: "Marinade Finance",
};

/** Programs whose accounts represent a multisig / DAO controller of Ed25519 member keys. */
export const MULTISIG_OWNERS = new Set<string>([
  PROGRAMS.SQUADS_V4,
  PROGRAMS.SQUADS_V3,
  PROGRAMS.SPL_GOVERNANCE,
]);

export const LAMPORTS_PER_SOL = 1_000_000_000;

/**
 * Solana post-quantum roadmap anchors used in recommendations.
 * Sources: solana.com/news/solana-is-going-post-quantum (Dec 3, 2026),
 * the Dec 14, 2026 Foundation update, and Helius' roadmap explainer.
 */
export const ROADMAP = {
  planPublished: "2026-12-03",
  workingGroup: "2026-12-09",
  pqKeyRegistry: "Q1 2027 (planned)",
  phase1AssetSecurity: "2027-03-31",
  phase2Consensus: "End of 2027",
  primarySource: "https://solana.com/news/solana-is-going-post-quantum",
} as const;
