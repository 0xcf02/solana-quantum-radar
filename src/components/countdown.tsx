"use client";

import { useEffect, useState } from "react";

/** Days until the roadmap's Phase 1 target (computed client-side only). */
export function Countdown({ target }: { target: string }) {
  const [days, setDays] = useState<number | null>(null);
  useEffect(() => {
    const update = () => setDays(Math.max(0, Math.ceil((Date.parse(`${target}T23:59:59Z`) - Date.now()) / 86_400_000)));
    update();
    const id = setInterval(update, 60_000);
    return () => clearInterval(id);
  }, [target]);
  return <span className="tabular-nums">{days ?? "…"}</span>;
}
