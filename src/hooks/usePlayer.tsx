import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from "react";
import type { PlayingAlbum } from "../types";
import {
  getSpotifyDevices,
  getPlaybackState,
  controlPlayback,
  playOnSpotify,
  transferPlayback,
  getAccessToken,
  reportNowPlaying,
} from "../services/api";

/**
 * Playback is remote-only: Crate never renders audio itself. It either hands the
 * album to a Spotify app that is already active, or deep-links into the Spotify
 * app on this device and starts the album there once it wakes up. Either way a
 * real Spotify client decodes the audio, so that device's own quality setting —
 * including lossless — applies.
 */

interface CurrentTrack {
  name: string;
  artist: string;
  image_url: string | null;
  uri: string;
  /** The album this track is from — null for podcast episodes. */
  album: PlayingAlbum | null;
}

/** What a just-pressed Play is starting, shown in the player bar until Spotify reports it. */
export interface StartingPlay {
  uri: string;
  title: string;
  artist: string;
  image_url: string | null;
  /** Where it's going, when an active device was found; null while Spotify opens on this device. */
  deviceName: string | null;
}

/** Shown in the bar while a play starts, so pressing Play always visibly does something. */
export interface PlayInfo {
  title: string;
  artist: string;
  image_url: string | null;
}

interface PlayerContextValue {
  deviceId: string | null;
  deviceName: string | null;
  supportsVolume: boolean;
  currentTrack: CurrentTrack | null;
  paused: boolean;
  position: number;
  duration: number;
  volume: number;
  /** Why the last play didn't start, shown until the next play or until it starts anyway. */
  playError: string | null;
  dismissPlayError(): void;
  /** A play Crate just asked for that Spotify hasn't reported yet. */
  starting: StartingPlay | null;
  /** True when the player bar is on screen (something playing or starting). */
  barVisible: boolean;
  /**
   * `source` is where the play started; the server records it as the pick's
   * mode. `info` is shown in the bar until Spotify reports the play.
   */
  playAlbum(uri: string, offset?: number, source?: string, info?: PlayInfo): Promise<void>;
  togglePlay(): Promise<void>;
  next(): Promise<void>;
  previous(): Promise<void>;
  seek(positionMs: number): Promise<void>;
  setVolume(v: number): Promise<void>;
  /** Move what's playing to another Spotify device (same track and position). */
  moveTo(deviceId: string, deviceName: string): Promise<void>;
}

const noop = async () => {};
const PlayerContext = createContext<PlayerContextValue>({
  deviceId: null,
  deviceName: null,
  supportsVolume: false,
  currentTrack: null,
  paused: true,
  position: 0,
  duration: 0,
  volume: 1,
  playError: null,
  dismissPlayError: () => {},
  starting: null,
  barVisible: false,
  playAlbum: noop,
  togglePlay: noop,
  next: noop,
  previous: noop,
  seek: noop,
  setVolume: noop,
  moveTo: noop,
});

const POLL_PLAYING_MS = 5000;
/** A play seen this soon after Crate asked for it is credited to where it was asked from. */
const ATTEMPT_CREDIT_MS = 15 * 60 * 1000;

function playErrorMessage(err: unknown): string {
  if ((err as { code?: string }).code === "NO_DEVICE") {
    return "Couldn't start it in Spotify. Press play there and it will still count.";
  }
  return "Couldn't start playback. If you play it in Spotify, it will still count.";
}
const POLL_IDLE_MS = 20000;
/** How long the bar says "Starting…" before giving up on Spotify reporting the play. */
const STARTING_TIMEOUT_MS = 15000;

/** Browser-tab players cap at 256kbps, so they're never a playback target. */
function isWebPlayer(device: { name: string }): boolean {
  return /web player/i.test(device.name ?? "");
}

export function PlayerProvider({ children }: { children: React.ReactNode }) {
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [deviceName, setDeviceName] = useState<string | null>(null);
  const [supportsVolume, setSupportsVolume] = useState(false);
  const [currentTrack, setCurrentTrack] = useState<CurrentTrack | null>(null);
  const [paused, setPaused] = useState(true);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(1);
  const [playError, setPlayError] = useState<string | null>(null);
  const [starting, setStarting] = useState<StartingPlay | null>(null);
  const startingRef = useRef<StartingPlay | null>(null);
  const startingTimerRef = useRef<ReturnType<typeof setTimeout>>();

  const updateStarting = useCallback((next: StartingPlay | null) => {
    startingRef.current = next;
    setStarting(next);
    clearTimeout(startingTimerRef.current);
    if (next) {
      startingTimerRef.current = setTimeout(() => {
        startingRef.current = null;
        setStarting(null);
      }, STARTING_TIMEOUT_MS);
    }
  }, []);

  // The last album Crate asked Spotify to play, and from where, so a play the
  // server didn't record (its request was lost) is still credited to that crate.
  const lastAttemptRef = useRef<{ uri: string; source?: string; at: number } | null>(null);
  // The album or playlist last reported as playing. Reported once per change,
  // so polling itself never causes a database write.
  const reportedContextRef = useRef<string | null>(null);
  // While a play request is in flight the server is about to record it, so a
  // report then could race it into a second pick; the next poll reports instead.
  const playInFlightRef = useRef(false);

  // Drives the poll cadence without making the poll effect depend on state.
  const isPlayingRef = useRef(false);
  // Baseline for interpolating position between polls: { position, at }.
  const positionBaseRef = useRef<{ position: number; at: number }>({ position: 0, at: 0 });
  // Suppresses state polling from clobbering an optimistic update that the
  // Spotify API hasn't caught up to yet (its state lags commands by ~1s).
  const suppressPollUntilRef = useRef(0);
  const volumeTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const seekTimerRef = useRef<ReturnType<typeof setTimeout>>();

  const applyState = useCallback((state: Awaited<ReturnType<typeof getPlaybackState>>) => {
    if (state.playing) {
      setCurrentTrack({
        name: state.playing.name,
        artist: state.playing.artist,
        image_url: state.playing.image_url,
        uri: state.playing.uri,
        album: state.playing.album ?? null,
      });
      setPaused(state.playing.paused);
      setPosition(state.playing.position);
      setDuration(state.playing.duration);
      isPlayingRef.current = !state.playing.paused;
      positionBaseRef.current = { position: state.playing.position, at: performance.now() };

      const ctx = state.playing.context_uri;
      // Spotify now reports what Play asked for, so the bar shows the real track.
      if (startingRef.current && ctx === startingRef.current.uri) {
        startingRef.current = null;
        clearTimeout(startingTimerRef.current);
        setStarting(null);
      }
      if (!state.playing.paused && ctx && /^spotify:(album|playlist):/.test(ctx) && ctx !== reportedContextRef.current && !playInFlightRef.current) {
        reportedContextRef.current = ctx;
        const attempt = lastAttemptRef.current;
        const credited = attempt && attempt.uri === ctx && Date.now() - attempt.at < ATTEMPT_CREDIT_MS;
        // It's playing after all (e.g. started by hand in Spotify), so the error no longer applies.
        if (credited) setPlayError(null);
        reportNowPlaying(ctx, credited ? attempt.source : undefined)
          .catch((err) => { console.warn("Now playing report failed", err); });
      }
    } else {
      setCurrentTrack(null);
      setPaused(true);
      isPlayingRef.current = false;
    }
    if (state.device) {
      setDeviceId(state.device.id);
      setDeviceName(state.device.name);
      setSupportsVolume(state.device.supports_volume);
      if (typeof state.device.volume_percent === "number") {
        setVolumeState(state.device.volume_percent / 100);
      }
    }
  }, []);

  const pollState = useCallback(async () => {
    if (performance.now() < suppressPollUntilRef.current) return;
    try {
      applyState(await getPlaybackState());
    } catch (err) {
      console.warn("Spotify state poll failed", err);
    }
  }, [applyState]);

  // Poll playback state, faster while something is playing. Skipped while the
  // tab is hidden so a backgrounded tab doesn't burn Spotify's rate limit.
  // The cadence is read from a ref rather than from state deps: applyState
  // builds a fresh track object each poll, so depending on it here would
  // re-run this effect — and fire an immediate poll — on every response.
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    const tick = async () => {
      if (cancelled) return;
      if (document.visibilityState === "visible") await pollState();
      if (cancelled) return;
      timer = setTimeout(tick, isPlayingRef.current ? POLL_PLAYING_MS : POLL_IDLE_MS);
    };
    void tick();

    // Coming back from the Spotify app is the moment playback most likely
    // changed, so re-sync immediately rather than waiting for the next tick.
    const onVisible = () => { if (document.visibilityState === "visible") void pollState(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [pollState]);

  // Advance position locally between polls so the seek bar moves smoothly.
  useEffect(() => {
    if (paused || !currentTrack) return;
    const timer = setInterval(() => {
      const { position: base, at } = positionBaseRef.current;
      setPosition(Math.min(base + (performance.now() - at), duration || Infinity));
    }, 500);
    return () => clearInterval(timer);
  }, [paused, duration, currentTrack]);

  /**
   * Play an album or playlist. If a Spotify app is already active, hand it straight over —
   * no app switch. Otherwise open the Spotify app on this device (the album URI
   * is itself the deep link) and have the server start the album as soon as that
   * app registers as a device.
   */
  const playAlbum = useCallback(async (uri: string, offset?: number, source?: string, info?: PlayInfo) => {
    lastAttemptRef.current = { uri, source, at: Date.now() };
    setPlayError(null);
    const show = (deviceName: string | null) => {
      if (info) updateStarting({ uri, title: info.title, artist: info.artist, image_url: info.image_url, deviceName });
    };
    show(null);
    let active: { id: string; name: string } | undefined;
    try {
      const { devices } = await getSpotifyDevices();
      active = devices.find((d) => d.is_active && !isWebPlayer(d));
    } catch (err) {
      console.warn("Spotify device list failed", err);
    }

    if (active) {
      show(active.name);
      try {
        await playOnSpotify(uri, active.id, offset, { source });
      } catch (err) {
        updateStarting(null);
        setPlayError(playErrorMessage(err));
        throw err;
      }
      setTimeout(() => { void pollState(); }, 700);
      return;
    }

    // Fire the play request before navigating: it is marked keepalive so it
    // survives this page being backgrounded when Spotify takes the foreground.
    // The token is fetched (and refreshed if expired) first, so the request
    // leaves synchronously; otherwise the page can be frozen in the background
    // while still waiting on the token, and the request is never sent.
    const accessToken = await getAccessToken();
    playInFlightRef.current = true;
    const started = playOnSpotify(uri, undefined, offset, { waitForDevice: true, source, accessToken })
      .catch((err) => {
        console.warn("Spotify play failed", err);
        updateStarting(null);
        setPlayError(playErrorMessage(err));
      })
      .finally(() => { playInFlightRef.current = false; });
    window.location.href = uri;
    await started;
    void pollState();
  }, [pollState, updateStarting]);

  // Transport commands carry no device id: they act on whatever is currently
  // active, which is by definition the thing the user is listening to.
  const command = useCallback(async (
    action: "resume" | "pause" | "next" | "previous" | "seek" | "volume",
    value?: number
  ) => {
    try {
      await controlPlayback(action, undefined, value);
    } catch (err) {
      console.warn(`Spotify ${action} failed`, err);
    }
    // Re-sync once Spotify has caught up, lifting the suppression window first
    // so this confirming poll isn't the one that gets skipped.
    setTimeout(() => {
      suppressPollUntilRef.current = 0;
      void pollState();
    }, 1400);
  }, [pollState]);

  const togglePlay = useCallback(async () => {
    const nextPaused = !paused;
    setPaused(nextPaused); // optimistic
    isPlayingRef.current = !nextPaused; // keeps the poll cadence in step
    suppressPollUntilRef.current = performance.now() + 1200;
    await command(nextPaused ? "pause" : "resume");
  }, [paused, command]);

  const next = useCallback(async () => { await command("next"); }, [command]);
  const previous = useCallback(async () => { await command("previous"); }, [command]);

  const seek = useCallback(async (positionMs: number) => {
    setPosition(positionMs);
    positionBaseRef.current = { position: positionMs, at: performance.now() };
    suppressPollUntilRef.current = performance.now() + 1500;
    // Debounced: dragging the bar would otherwise fire a request per pixel.
    clearTimeout(seekTimerRef.current);
    seekTimerRef.current = setTimeout(() => { void command("seek", positionMs); }, 250);
  }, [command]);

  const setVolume = useCallback(async (v: number) => {
    const clamped = Math.max(0, Math.min(1, v));
    setVolumeState(clamped);
    clearTimeout(volumeTimerRef.current);
    volumeTimerRef.current = setTimeout(() => {
      void command("volume", Math.round(clamped * 100));
    }, 250);
  }, [command]);

  // Optimistic: the label switches at once, and the confirming poll in
  // command()'s style re-syncs once Spotify has moved (it lags ~1s). Errors
  // propagate so the picker can say why a device refused.
  const moveTo = useCallback(async (id: string, name: string) => {
    setDeviceId(id);
    setDeviceName(name);
    suppressPollUntilRef.current = performance.now() + 2500;
    try {
      await transferPlayback(id);
    } finally {
      setTimeout(() => {
        suppressPollUntilRef.current = 0;
        void pollState();
      }, 1800);
    }
  }, [pollState]);

  const dismissPlayError = useCallback(() => setPlayError(null), []);

  return (
    <PlayerContext.Provider
      value={{
        deviceId, deviceName, supportsVolume,
        currentTrack, paused, position, duration, volume,
        playError, dismissPlayError,
        starting, barVisible: !!currentTrack || !!starting,
        playAlbum, togglePlay, next, previous, seek, setVolume, moveTo,
      }}
    >
      {children}
    </PlayerContext.Provider>
  );
}

export function usePlayer(): PlayerContextValue {
  return useContext(PlayerContext);
}
