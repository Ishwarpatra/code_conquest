import { useEffect, useRef, useState, type RefObject } from "react";
import { prefersReducedMotion } from "./useCycle";

export const HAS_IO = typeof window !== "undefined" && typeof window.IntersectionObserver === "function";

/** True while the element is on screen. Without IntersectionObserver (old browsers, tests) it stays false. */
export function useInView<T extends Element>(margin = "0px"): [RefObject<T | null>, boolean] {
  const ref = useRef<T | null>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || !HAS_IO) return;
    const io = new IntersectionObserver((entries) => setInView(entries.some((e) => e.isIntersecting)), { rootMargin: margin });
    io.observe(el);
    return () => io.disconnect();
  }, [margin]);
  return [ref, inView];
}

/**
 * Plays a looping script: stays on step i for durations[i] ms, then moves on.
 * Only runs while `active`; with reduced motion it rests on `rest` and never moves.
 */
export function useScript(durations: readonly number[], active: boolean, rest: number): [number, (i: number) => void] {
  const reduce = prefersReducedMotion();
  const [i, setI] = useState(reduce ? rest : 0);
  useEffect(() => {
    if (!active || reduce || durations.length < 2) return;
    const t = window.setTimeout(() => setI((n) => (n + 1) % durations.length), durations[i] ?? 2000);
    return () => window.clearTimeout(t);
  }, [i, active, reduce, durations]);
  return [reduce ? rest : i, setI];
}
