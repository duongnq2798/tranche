"use client";
// The signature ritual: press and hold for 600 ms to commit money. Enter
// confirms at once, Space holds, a click from assistive technology confirms;
// a plain mouse click only explains what to do. A timer decides, not the
// animation.
import { useCallback, useEffect, useRef, useState } from "react";

const HOLD_MS = 600;

export function HoldButton({
  label,
  disabled,
  busy,
  onConfirm,
  onHint,
}: {
  label: string;
  disabled?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onHint?: (text: string) => void;
}) {
  const [holding, setHolding] = useState(false);
  const [slack, setSlack] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fired = useRef(false);

  const stop = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  }, []);

  const start = useCallback(() => {
    if (disabled || busy || timer.current) return;
    fired.current = false;
    setHolding(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      fired.current = true;
      setHolding(false);
      onConfirm();
    }, HOLD_MS);
  }, [busy, disabled, onConfirm]);

  const release = useCallback(() => {
    if (!timer.current) return;
    stop();
    if (!fired.current) {
      setSlack(true);
      onHint?.("Keep holding until the bar fills.");
    }
  }, [onHint, stop]);

  useEffect(() => () => stop(), [stop]);
  useEffect(() => {
    if (!slack) return;
    const t = setTimeout(() => setSlack(false), 300);
    return () => clearTimeout(t);
  }, [slack]);

  return (
    <button
      type="button"
      className={`hold${holding ? " holding" : ""}${busy ? " busy" : ""}${slack ? " slack" : ""}`}
      disabled={disabled}
      aria-busy={busy || undefined}
      aria-describedby="hold-help"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        start();
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          if (!disabled && !busy) onConfirm();
        } else if (e.key === " " && !e.repeat) {
          e.preventDefault();
          start();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === " ") {
          e.preventDefault(); // no synthetic click: the hold timer alone decides
          release();
        }
      }}
      onClick={(e) => {
        // detail 0: a click from assistive technology or a keyboard, not a mouse.
        if (e.detail === 0 && !disabled && !busy && !fired.current) onConfirm();
        else if (e.detail > 0 && !fired.current && !holding) onHint?.("Press and hold to confirm.");
      }}
    >
      <span className="pour" aria-hidden="true" />
      <span id="hold-help" className="sr-only">
        Press and hold, or press Enter, to confirm.
      </span>
      <span>{label}</span>
    </button>
  );
}
