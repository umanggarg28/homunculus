import { useEffect, useRef, useState } from "react";
import { api, type Approval } from "@/lib/api";
import { useApprovals } from "@/hooks/useApprovals";

// Allowing takes a deliberate hold, so a stray click never runs anything.
export const HOLD_MS = 600;
const NUDGE_MS = 1400;

export interface Asking {
  busy: boolean;
  error: string | null;
  note: string;
  setNote: (note: string) => void;
  /** True while the allow button is held down. */
  holding: boolean;
  /** True for a moment after a hold was let go too early. */
  nudged: boolean;
  deny: () => void;
  done: () => void;
  /** Props for the button that allows the request once it is held. */
  holdProps: {
    onPointerDown: (e: React.PointerEvent) => void;
    onPointerUp: () => void;
    onPointerLeave: () => void;
    onPointerCancel: () => void;
    onClick: (e: React.MouseEvent) => void;
  };
}

/** One approval request's answers: hold to allow, don't allow, or mark a hand-off done.
 *  With `keys`, the request also answers to the keyboard: hold O to allow, press D to
 *  not allow. Only the request at the top should take keys. */
export function useAsk(a: Approval, keys: boolean): Asking {
  const { refresh } = useApprovals();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [holding, setHolding] = useState(false);
  const [nudged, setNudged] = useState(false);
  const timer = useRef<number>();
  const nudge = useRef<number>();

  const act = async (call: () => Promise<Approval>) => {
    setBusy(true);
    setError(null);
    try {
      await call();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  const allow = () => act(() => api.approve(a.id));
  const deny = () => act(() => api.deny(a.id, note));
  const done = () => act(() => api.done(a.id, note));
  const startHold = () => {
    if (busy) return;
    setHolding(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setHolding(false);
      allow();
    }, HOLD_MS);
  };
  const endHold = () => {
    if (!holding) return;
    window.clearTimeout(timer.current);
    setHolding(false);
    setNudged(true);
    window.clearTimeout(nudge.current);
    nudge.current = window.setTimeout(() => setNudged(false), NUDGE_MS);
  };

  useEffect(() => {
    if (!keys || a.kind !== "ask") return;
    const typing = (e: KeyboardEvent) => (e.target as HTMLElement | null)?.closest?.("textarea, input, select");
    const down = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]") || typing(e) || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (e.key.toLowerCase() === "o") {
        e.preventDefault();
        startHold();
      } else if (e.key.toLowerCase() === "d") {
        e.preventDefault();
        deny();
      }
    };
    const up = (e: KeyboardEvent) => e.key.toLowerCase() === "o" && endHold();
    document.addEventListener("keydown", down);
    document.addEventListener("keyup", up);
    return () => {
      document.removeEventListener("keydown", down);
      document.removeEventListener("keyup", up);
    };
  });

  useEffect(() => () => window.clearTimeout(timer.current), []);

  return {
    busy,
    error,
    note,
    setNote,
    holding,
    nudged,
    deny,
    done,
    holdProps: {
      onPointerDown: (e) => {
        if (e.button) return;
        e.preventDefault();
        startHold();
      },
      onPointerUp: endHold,
      onPointerLeave: endHold,
      onPointerCancel: endHold,
      // Enter, Space and assistive technology press a button without a pointer; they
      // allow at once, because a hold is not something they can do.
      onClick: (e) => {
        if (e.detail === 0) allow();
      },
    },
  };
}
