import { useEffect, useState } from "react";

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Steps through 0..length-1 on a timer. Stays on 0 when `active` is false or the user prefers reduced motion. */
export function useCycle(length: number, ms: number, active = true): number {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (!active || length < 2 || prefersReducedMotion()) {
      setI(0);
      return;
    }
    const t = window.setInterval(() => setI((n) => (n + 1) % length), ms);
    return () => window.clearInterval(t);
  }, [length, ms, active]);
  return i;
}
