import type { Cluster } from "./types";

export interface Sample {
  id: string;
  label: string;
  blurb: string;
  address: string;
  cluster: Cluster;
}

/** One-click presets shown in the UI (verified against mainnet, see README). */
export const SAMPLES: Sample[] = [
  {
    id: "eoa",
    label: "High-value wallet (EOA)",
    blurb: "On-curve Ed25519 key holding ~9M SOL and thousands of token positions",
    address: "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM",
    cluster: "mainnet-beta",
  },
  {
    id: "pda",
    label: "PDA vault (off-curve)",
    blurb: "Jupiter v6's upgrade-authority vault: no private key",
    address: "CvQZZ23qYDWF2RUpxYJ8y9K4skmuvYEEjH7fK58jtipQ",
    cluster: "mainnet-beta",
  },
  {
    id: "program",
    label: "Upgradeable program",
    blurb: "Jupiter Aggregator v6, BPF Upgradeable Loader",
    address: "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4",
    cluster: "mainnet-beta",
  },
  {
    id: "mint",
    label: "Stablecoin mint",
    blurb: "USDC: mint and freeze authorities",
    address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    cluster: "mainnet-beta",
  },
  {
    id: "immutable",
    label: "Immutable program",
    blurb: "SPL Token program (BPF Loader 2)",
    address: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    cluster: "mainnet-beta",
  },
];
