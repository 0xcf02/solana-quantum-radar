# X launch thread: Solana Quantum Radar

**1/**
On Solana, your address IS your public key.

No hash shield like Bitcoin's P2PKH. When a quantum computer runs Shor's algorithm, every funded wallet is a target at once.

So I built Solana Quantum Radar, a post-quantum scanner 🛰️

https://solana-quantum-radar.vercel.app

#quantum- @solana

**2/**
A real cryptographic check, not a vibe score:

Does the address decompress to a point on the Ed25519 curve?
• Yes → a private key exists, and its public key is already public
• No → it's a PDA. No private key, nothing for Shor to recover

Via @solana/kit isOffCurveAddress

**3/**
But "off-curve = safe" is only half the story.

Radar walks the authority chain behind each account:
• program upgrade authorities
• mint, freeze and Token-2022 permanent-delegate keys
• stake and vote withdraw authorities
• the multisig or program that controls a PDA vault

**4/**
Real mainnet results:

🔴 USDC mint: 78 CRITICAL. Mint and freeze authorities are single Ed25519 keys over ~$7.9B supply
🟠 Jupiter v6: 45 ELEVATED. Upgradeable via a Squads multisig vault PDA (auto-detected)
🟢 SPL Token program: 5 MINIMAL. Immutable

**5/**
Every report maps to Solana's official post-quantum roadmap:

• PQ Key Registry: keep your address, add Falcon / ML-DSA keys
• Ed25519-PoKoS: a ZK proof of seed ownership as the fallback
• SIMD-0759 typed signers
• Phase 1 asset security by Mar 31, 2027

**6/**
Built with:
• Next.js 16, @solana/kit and the official @solana-program clients
• Kit codecs for loader state
• RPC fallback with a circuit breaker: no API keys needed
• deterministic scoring, documented in the README

Open source 👇
https://github.com/0xcf02/solana-quantum-radar

**7/**
Check your wallet, your protocol's upgrade authority and your token's mint key before the deadline.

Read-only. No wallet connection, no signatures.

https://solana-quantum-radar.vercel.app

#quantum- #Solana #PostQuantum
