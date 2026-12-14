/**
 * Best-effort USD pricing via Jupiter's public price API (no key required).
 * Pricing is optional: any failure returns an empty map and the report
 * falls back to native SOL / token amounts.
 */
const JUP_PRICE_URL = "https://lite-api.jup.ag/price/v3";
const MAX_IDS_PER_CALL = 50;

export async function fetchUsdPrices(
  mints: string[],
  timeoutMs = 4000,
): Promise<Map<string, number>> {
  const prices = new Map<string, number>();
  const unique = [...new Set(mints)];
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += MAX_IDS_PER_CALL) {
    chunks.push(unique.slice(i, i + MAX_IDS_PER_CALL));
  }

  await Promise.all(
    chunks.map(async (ids) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const res = await fetch(`${JUP_PRICE_URL}?ids=${ids.join(",")}`, {
          signal: ctrl.signal,
          cache: "no-store",
        });
        if (!res.ok) return;
        const body = (await res.json()) as Record<
          string,
          { usdPrice?: number } | null
        >;
        for (const [mint, entry] of Object.entries(body)) {
          if (entry && typeof entry.usdPrice === "number" && Number.isFinite(entry.usdPrice)) {
            prices.set(mint, entry.usdPrice);
          }
        }
      } catch {
        // pricing is optional
      } finally {
        clearTimeout(timer);
      }
    }),
  );
  return prices;
}
