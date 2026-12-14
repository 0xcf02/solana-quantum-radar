/**
 * Offline unit tests for the cryptographic classification and scoring rules.
 * Run: npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  address,
  generateKeyPairSigner,
  getAddressEncoder,
  getProgramDerivedAddress,
  isOffCurveAddress,
} from "@solana/kit";
import { classifyKey, InvalidAddressError, parseAddress } from "../src/lib/scanner";
import { controlOf, tierFor, valuePoints } from "../src/lib/risk";

test("freshly generated Ed25519 keypair addresses are on-curve", async () => {
  for (let i = 0; i < 25; i++) {
    const signer = await generateKeyPairSigner();
    assert.equal(classifyKey(signer.address), "ed25519-pubkey");
  }
});

test("program derived addresses are off-curve", async () => {
  const program = address("JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4");
  for (const seed of ["vault", "authority", "radar"]) {
    const [pda] = await getProgramDerivedAddress({ programAddress: program, seeds: [seed] });
    assert.equal(isOffCurveAddress(pda), true);
    assert.equal(classifyKey(pda), "off-curve");
  }
});

test("associated token accounts (ATAs) are off-curve PDAs", async () => {
  const owner = address("9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM");
  const enc = getAddressEncoder();
  const [ata] = await getProgramDerivedAddress({
    programAddress: address("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"),
    seeds: [
      enc.encode(owner),
      enc.encode(address("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA")),
      enc.encode(address("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v")),
    ],
  });
  assert.equal(classifyKey(ata), "off-curve");
  assert.equal(classifyKey(owner), "ed25519-pubkey");
});

test("known mainnet addresses classify as verified on-chain", () => {
  // Verified live: Squads v3 vault PDA controlling Jupiter v6 upgrades.
  assert.equal(classifyKey("CvQZZ23qYDWF2RUpxYJ8y9K4skmuvYEEjH7fK58jtipQ"), "off-curve");
  // USDC mint authority (single key).
  assert.equal(classifyKey("BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG"), "ed25519-pubkey");
});

test("parseAddress rejects malformed input", () => {
  assert.throws(() => parseAddress("not-an-address"), InvalidAddressError);
  assert.throws(() => parseAddress("0OIl"), InvalidAddressError);
  assert.equal(parseAddress("  11111111111111111111111111111111  "), "11111111111111111111111111111111");
});

test("value tiers (USD and SOL fallback)", () => {
  assert.equal(valuePoints(5_000_000, 0), 45);
  assert.equal(valuePoints(150_000, 0), 35);
  assert.equal(valuePoints(20_000, 0), 25);
  assert.equal(valuePoints(2_000, 0), 15);
  assert.equal(valuePoints(50, 0), 5);
  assert.equal(valuePoints(1, 0), 0);
  assert.equal(valuePoints(null, 20_000), 45);
  assert.equal(valuePoints(null, 0.05), 0);
});

test("risk tiers", () => {
  assert.equal(tierFor(100), "CRITICAL");
  assert.equal(tierFor(75), "CRITICAL");
  assert.equal(tierFor(74), "HIGH");
  assert.equal(tierFor(50), "HIGH");
  assert.equal(tierFor(30), "ELEVATED");
  assert.equal(tierFor(10), "LOW");
  assert.equal(tierFor(9), "MINIMAL");
});

test("authority control classification", () => {
  assert.equal(controlOf(undefined), "none");
  assert.equal(controlOf({ role: "x", address: null, keyClass: null, note: "" }), "none");
  assert.equal(controlOf({ role: "x", address: "a", keyClass: "ed25519-pubkey", note: "" }), "ed25519");
  assert.equal(controlOf({ role: "x", address: "a", keyClass: "off-curve", ownerLabel: "Squads v4 multisig", note: "" }), "multisig");
  assert.equal(controlOf({ role: "x", address: "a", keyClass: "off-curve", ownerLabel: null, note: "" }), "pda");
});
