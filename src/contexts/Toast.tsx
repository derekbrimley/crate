import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { usePlayer } from "../hooks/usePlayer";

/**
 * One small message at a time, just above the player bar (or the nav), for
 * things that happened out of sight: a save that failed, or a removal that
 * can still be undone. A failure shows in place of silence.
 */
export interface ToastOptions {
  message: string;
  /** "error" draws it in the danger color. */
  tone?: "info" | "error";
  /** A button on the toast, e.g. Undo or Retry. Pressing it closes the toast. */
  action?: { label: string; run: () => void };
  /** Runs when the toast times out or is replaced without its action being pressed. */
  onExpire?: () => void;
  /** Default 4s; 6s with an action. */
  durationMs?: number;
}

interface ToastContextValue {
  show(options: ToastOptions): void;
  /** Shorthand for an error toast. */
  error(message: string, retry?: () => void): void;
}

const ToastContext = createContext<ToastContextValue>({ show: () => {}, error: () => {} });

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<(ToastOptions & { key: number }) | null>(null);
  const current = useRef<(ToastOptions & { key: number }) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const { barVisible } = usePlayer();

  // Closing without the action counts as letting it expire, so a pending
  // removal still goes through when another toast replaces it.
  const close = useCallback((ran: boolean) => {
    clearTimeout(timer.current);
    const t = current.current;
    current.current = null;
    setToast(null);
    if (t && !ran) t.onExpire?.();
  }, []);

  const show = useCallback((options: ToastOptions) => {
    close(false);
    const next = { ...options, key: Date.now() };
    current.current = next;
    setToast(next);
    timer.current = setTimeout(() => close(false), options.durationMs ?? (options.action ? 6000 : 4000));
  }, [close]);

  const error = useCallback((message: string, retry?: () => void) => {
    show({ message, tone: "error", action: retry ? { label: "Retry", run: retry } : undefined });
  }, [show]);

  // A pending removal shouldn't be lost if the app is closed mid-countdown.
  useEffect(() => {
    const flush = () => { if (document.visibilityState === "hidden") close(false); };
    document.addEventListener("visibilitychange", flush);
    return () => document.removeEventListener("visibilitychange", flush);
  }, [close]);

  return (
    <ToastContext.Provider value={{ show, error }}>
      {children}
      {toast && (
        <div
          key={toast.key}
          role={toast.tone === "error" ? "alert" : "status"}
          className="fixed left-0 right-0 z-[90] flex justify-center pointer-events-none animate-panel-open"
          style={{ bottom: `calc(var(--nav-h) + var(--safe-b) + ${barVisible ? "var(--player-h) + " : ""}10px)`, padding: "0 12px" }}
        >
          <div
            className="pointer-events-auto flex items-center gap-3 font-mono w-full max-w-md"
            style={{
              background: "rgb(var(--c-modal))",
              border: `1px solid rgb(var(${toast.tone === "error" ? "--c-danger" : "--c-border"}))`,
              boxShadow: "0 8px 28px rgba(0,0,0,0.7)",
              padding: "6px 6px 6px 14px",
              minHeight: 52,
            }}
          >
            <p className="flex-1 min-w-0" style={{ fontSize: 14, color: toast.tone === "error" ? "rgb(var(--c-danger))" : "rgb(var(--c-text))" }}>
              {toast.message}
            </p>
            {toast.action && (
              <button
                type="button"
                onClick={() => { const run = toast.action!.run; close(true); run(); }}
                className="shrink-0 font-mono cursor-pointer"
                style={{ minHeight: 40, padding: "0 14px", fontSize: 14, color: "rgb(var(--c-accent))", background: "transparent", border: "1px solid rgb(var(--c-accent) / calc(0.5 * var(--tint)))" }}
              >
                {toast.action.label}
              </button>
            )}
            <button
              type="button"
              onClick={() => close(false)}
              aria-label="Dismiss"
              className="shrink-0 flex items-center justify-center cursor-pointer"
              style={{ width: 40, height: 40, color: "rgb(var(--c-muted))", background: "transparent", border: "none" }}
            >
              ✕
            </button>
          </div>
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}
