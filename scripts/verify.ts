/**
 * Runs the production scan pipeline against live Solana accounts and prints a
 * compact table (plus optional JSON) so heuristics can be verified end to end.
 *
 *   npx tsx scripts/verify.ts                      # built-in sample set (mainnet)
 *   npx tsx scripts/verify.ts <address> [devnet]   # any address
 *   npx tsx scripts/verify.ts --json out.json      # also dump full reports
 */
import { writeFileSync } from "node:fs";
import { SAMPLES } from "../src/lib/samples";
import { scanAddress } from "../src/lib/scanner";
import type { Cluster } from "../src/lib/types";

async function main() {
  const args = process.argv.slice(2);
  const jsonIdx = args.indexOf("--json");
  const jsonOut = jsonIdx >= 0 ? args.splice(jsonIdx, 2)[1] : null;

  const targets: { label: string; address: string; cluster: Cluster }[] = args.length
    ? [{ label: "custom", address: args[0], cluster: (args[1] as Cluster) ?? "mainnet-beta" }]
    : SAMPLES.map((s) => ({ label: s.label, address: s.address, cluster: s.cluster }));

  const reports = [];
  for (const t of targets) {
    const started = Date.now();
    try {
      const r = await scanAddress(t.address, t.cluster);
      reports.push(r);
      console.log(`\n=== ${t.label} (${t.cluster}) — ${Date.now() - started} ms ===`);
      console.log(`${r.address}`);
      console.log(`kind=${r.kind} | keyClass=${r.keyClass} | score=${r.score} ${r.tier}`);
      console.log(r.summary);
      for (const a of r.authorities) {
        console.log(`  · ${a.role}: ${a.address ?? "none"} [${a.keyClass ?? "-"}${a.ownerLabel ? ` / ${a.ownerLabel}` : a.ownerProgram ? ` / owner ${a.ownerProgram}` : ""}]`);
      }
      for (const f of r.findings) console.log(`  [${f.severity.padEnd(8)}] +${String(f.points).padStart(2)} ${f.id} ${f.title}`);
      if (r.activity) console.log(`  activity: ${r.activity.signatureCount}${r.activity.capped ? "+" : ""} sigs, signedRecently=${r.activity.signedRecently}`);
      if (r.warnings.length) console.log(`  warnings: ${r.warnings.join(" | ")}`);
      console.log(`  rpc: ${r.rpc.endpoint} attempts=${r.rpc.attempts} fallbacks=${r.rpc.fallbacks}`);
    } catch (e) {
      console.log(`\n=== ${t.label} FAILED: ${(e as Error).message}`);
    }
  }
  if (jsonOut) writeFileSync(jsonOut, JSON.stringify(reports, null, 2));
}

main();
