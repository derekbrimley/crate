import React, { useEffect, useState } from "react";
import type { SpotifyDevice } from "../types";
import { getSpotifyDevices } from "../services/api";
import { usePlayer } from "../hooks/usePlayer";

/** Browser-tab players cap at 256kbps, so they're never a playback target. */
function isWebPlayer(device: { name: string }): boolean {
  return /web player/i.test(device.name ?? "");
}

function DeviceIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M4 6h16v10H4zm0 12h16v2H4zM6 8v6h12V8z" opacity="0.9" />
    </svg>
  );
}

/**
 * The "playing on" label in the player bar. Tapping it lists the Spotify
 * Connect devices Spotify can see right now; picking one moves the music
 * there, same track and position. Spotify only lists apps that are open (and
 * Cast speakers mostly while they're already playing), so the list says so.
 */
export function DevicePicker() {
  const { deviceId, deviceName, moveTo } = usePlayer();
  const [open, setOpen] = useState(false);
  const [devices, setDevices] = useState<SpotifyDevice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setDevices(null);
    setError(null);
    getSpotifyDevices()
      .then(({ devices }) => { if (!cancelled) setDevices(devices.filter((d) => !isWebPlayer(d))); })
      .catch((err: unknown) => { if (!cancelled) setError(err instanceof Error ? err.message : "Couldn't list devices"); });
    return () => { cancelled = true; };
  }, [open]);

  const choose = async (device: SpotifyDevice) => {
    if (device.id === deviceId) { setOpen(false); return; }
    setMoving(device.id);
    setError(null);
    try {
      await moveTo(device.id, device.name);
      setOpen(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : `Couldn't move to ${device.name}`);
    } finally {
      setMoving(null);
    }
  };

  if (!deviceName) return null;

  return (
    <div className="relative min-w-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Choose where this plays"
        aria-label={`Playing on ${deviceName}. Choose where this plays`}
        className="flex items-center justify-center sm:justify-start gap-1.5 min-w-0 max-w-full font-mono text-[12px] cursor-pointer hover:text-crate-text transition-colors"
        style={{ color: open ? "rgb(var(--c-accent))" : "rgb(var(--c-muted))", minHeight: 44, minWidth: 36 }}
      >
        <DeviceIcon className="w-5 h-5 sm:w-3.5 sm:h-3.5 shrink-0" />
        <span className="hidden sm:inline truncate">{deviceName}</span>
        <span aria-hidden className="hidden sm:inline shrink-0">▾</span>
      </button>

      {open && (
        <>
          <div onClick={() => setOpen(false)} className="fixed inset-0 z-[59]" />
          <div
            role="menu"
            className="absolute z-[60] animate-panel-open"
            style={{
              bottom: "calc(100% + 6px)",
              // Opens leftward: the button sits just left of the transport controls.
              right: 0,
              width: 260,
              maxWidth: "calc(100vw - 24px)",
              background: "rgb(var(--c-elevated))",
              border: "1px solid rgb(var(--c-border))",
              boxShadow: "0 8px 32px rgba(0,0,0,0.85)",
            }}
          >
            <div className="font-mono" style={{ padding: "10px 14px 6px", fontSize: 12, letterSpacing: "0.15em", color: "rgb(var(--c-muted))" }}>
              PLAY ON
            </div>
            {devices === null && !error && (
              <div className="font-mono text-[13px]" style={{ padding: "10px 14px", color: "rgb(var(--c-muted))" }}>Looking…</div>
            )}
            {devices?.map((d) => {
              const active = d.id === deviceId;
              return (
                <button
                  key={d.id}
                  role="menuitemradio"
                  aria-checked={active}
                  disabled={moving !== null}
                  onClick={() => { void choose(d); }}
                  className="flex items-center gap-2 w-full text-left font-mono cursor-pointer disabled:cursor-wait"
                  style={{
                    minHeight: 44,
                    padding: "0 14px",
                    fontSize: 13,
                    color: active ? "rgb(var(--c-accent))" : "rgb(var(--c-text))",
                    background: "transparent",
                    border: "none",
                    borderTop: "1px solid rgb(var(--c-border))",
                  }}
                >
                  <DeviceIcon className="w-3.5 h-3.5 shrink-0" />
                  <span className="flex-1 truncate">{d.name}</span>
                  {moving === d.id ? <span aria-hidden>…</span> : active && <span aria-hidden>✓</span>}
                </button>
              );
            })}
            {error && (
              <div className="font-mono text-[12px]" style={{ padding: "10px 14px", borderTop: "1px solid rgb(var(--c-border))", color: "rgb(var(--c-danger))" }}>
                {error}
              </div>
            )}
            <div className="font-mono text-[11px]" style={{ padding: "8px 14px 10px", borderTop: "1px solid rgb(var(--c-border))", color: "rgb(var(--c-muted))" }}>
              Not listed? Open Spotify on it first. Chromecasts show up only while they're playing.
            </div>
          </div>
        </>
      )}
    </div>
  );
}
