import { useEffect, useRef, useState } from "react";
import { DURATION, prefersReducedMotion } from "../../design/tokens";

export type PresenceState = "entering" | "open" | "exiting";

/**
 * Keep something mounted while it animates out. Returns the value to render (the last
 * non-null value while exiting) and its state, which becomes a data-presence attribute
 * that CSS animates with transform/opacity only. Interaction is never blocked: an exiting
 * element has pointer-events: none, and reopening cancels the exit at once.
 */
export function usePresence<T>(value: T | null | undefined | false, exitMs: number = DURATION[3]): { value: T | null; state: PresenceState } {
  const [shown, setShown] = useState<T | null>(value || null);
  const [state, setState] = useState<PresenceState>(value ? "open" : "exiting");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (value) {
      setShown(value);
      setState((s) => (s === "open" ? "open" : "entering"));
      timer.current = setTimeout(() => setState("open"), DURATION[3]);
    } else if (shown !== null) {
      const ms = prefersReducedMotion() ? 0 : exitMs;
      setState("exiting");
      timer.current = setTimeout(() => setShown(null), ms);
    }
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return { value: value || shown, state: value ? state === "exiting" ? "entering" : state : "exiting" };
}
