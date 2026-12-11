import React, { useState } from "react";
import { usePlayer } from "../hooks/usePlayer";
import { NowPlayingSheet } from "./NowPlayingSheet";
import { DevicePicker } from "./DevicePicker";

function fmt(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) ms = 0;
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function PlayerBar() {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const {
    currentTrack, paused, togglePlay, next, previous, position, duration,
    volume, seek, setVolume, supportsVolume, playError, dismissPlayError,
  } = usePlayer();

  const notice = playError && (
    <div
      role="alert"
      className="flex items-center gap-3 px-4 py-2 border-t font-mono text-[13px] text-crate-text"
      style={{ background: "rgb(var(--c-elevated))", borderColor: "rgb(var(--c-border))" }}
    >
      <p className="flex-1 min-w-0">{playError}</p>
      <button
        type="button"
        onClick={dismissPlayError}
        aria-label="Dismiss"
        className="shrink-0 w-8 h-8 flex items-center justify-center text-crate-muted hover:text-crate-text cursor-pointer"
      >
        ✕
      </button>
    </div>
  );

  if (!currentTrack) {
    return notice ? (
      <div className="fixed left-0 right-0 z-50" style={{ bottom: "calc(var(--nav-h) + var(--safe-b))" }}>
        {notice}
      </div>
    ) : null;
  }

  const btn = "flex items-center justify-center w-14 h-14 text-crate-text/80 hover:text-crate-text transition-colors cursor-pointer";

  // Podcast episodes have no album, so there are no album details to open.
  const album = currentTrack.album;

  return (
    <div className="fixed left-0 right-0 z-50" style={{ bottom: "calc(var(--nav-h) + var(--safe-b))" }}>
      {/* Details for the playing album, stacked directly above the bar so the
          transport controls stay visible and usable while it's open. */}
      {detailsOpen && album && (
        <NowPlayingSheet album={album} onClose={() => setDetailsOpen(false)} />
      )}
      {notice}

      <div
        className="relative z-50 flex flex-col gap-1 px-4 py-2 border-t"
        style={{ background: "rgb(var(--c-elevated))", borderColor: "rgb(var(--c-border))" }}
      >
        <div className="flex items-center gap-3">
          {/* Art + title open the album's details pane, where it can be added
              to or removed from favorites / recommendations. */}
          <button
            type="button"
            onClick={() => setDetailsOpen((open) => !open)}
            disabled={!album}
            aria-label={album ? `Album details for ${album.name}` : undefined}
            aria-expanded={album ? detailsOpen : undefined}
            className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer disabled:cursor-default"
          >
            {currentTrack.image_url && (
              <img
                src={currentTrack.image_url}
                alt=""
                className="w-14 h-14 object-cover shrink-0"
                style={{ outline: detailsOpen ? "1px solid rgb(var(--c-accent))" : undefined }}
              />
            )}

            <div className="min-w-0 flex-1">
              <p className="truncate font-mono text-[14px] text-crate-text">{currentTrack.name}</p>
              <p className="truncate font-mono text-[13px] text-crate-muted">{currentTrack.artist}</p>
            </div>
          </button>

          {/* Where it's playing; tap to move it to another Spotify device.
              The name shows from sm up; phones get the icon alone. */}
          <div className="shrink-0 sm:max-w-[160px]">
            <DevicePicker />
          </div>

          {/* Volume — hidden on devices that reject remote volume (e.g. iOS) */}
          {supportsVolume && (
            <div className="hidden sm:flex items-center gap-1.5 w-24">
              <svg className="w-3.5 h-3.5 text-crate-muted shrink-0" viewBox="0 0 24 24" fill="currentColor">
                <path d="M3 10v4h4l5 5V5L7 10H3zm13.5 2a4.5 4.5 0 00-2.5-4.03v8.06A4.5 4.5 0 0016.5 12z" />
              </svg>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={volume}
                onChange={(e) => { void setVolume(Number(e.target.value)); }}
                className="w-full touch-range accent-crate-accent cursor-pointer"
                aria-label="Volume"
              />
            </div>
          )}

          {/* Transport */}
          <div className="flex items-center gap-2">
            <button aria-label="Previous" className={btn} onClick={() => { void previous(); }}>
              <svg className="w-8 h-8" viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" /></svg>
            </button>
            <button aria-label={paused ? "Play" : "Pause"} className={btn} onClick={() => { void togglePlay(); }}>
              {paused ? (
                <svg className="w-10 h-10" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
              ) : (
                <svg className="w-10 h-10" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h4v14H6zm8 0h4v14h-4z" /></svg>
              )}
            </button>
            <button aria-label="Next" className={btn} onClick={() => { void next(); }}>
              <svg className="w-8 h-8" viewBox="0 0 24 24" fill="currentColor"><path d="M16 6h2v12h-2zm-2 6L5.5 6v12z" /></svg>
            </button>
          </div>
        </div>

        {/* Seek bar */}
        <div className="flex items-center gap-2">
          <span className="font-mono text-[13px] text-crate-muted shrink-0 w-12 text-right">{fmt(position)}</span>
          <input
            type="range"
            min={0}
            max={duration || 0}
            step={1000}
            value={Math.min(position, duration || 0)}
            onChange={(e) => { void seek(Number(e.target.value)); }}
            className="flex-1 touch-range accent-crate-accent cursor-pointer"
            aria-label="Seek"
          />
          <span className="font-mono text-[13px] text-crate-muted shrink-0 w-12">{fmt(duration)}</span>
        </div>
      </div>
    </div>
  );
}
