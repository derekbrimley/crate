import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getAuthenticatedUser } from "../../lib/auth";
import {
  getSavedAlbums,
  getUserPlaylists,
  getPlaylistAlbums,
  getBestImageUrl,
  startPlayback,
  startPlaybackWhenReady,
  getDevices,
  getPlaybackState,
  controlPlayback,
  transferPlayback,
  type PlayerAction,
} from "../../lib/spotify";
import { getItems, recordPlay } from "../../lib/queries";
import { parsePlayTarget } from "../../lib/plays";

// wait_for_device holds the request open while a woken Spotify app registers,
// so this needs more than the default 10s ceiling.
export const config = { maxDuration: 15 };

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Every GET here is a read; play and control are "play". Household tokens get
  // both, so the kitchen dashboard can see devices and state and start an album.
  const user = await getAuthenticatedUser(req.headers.authorization, req.method === "GET" ? "read" : "play");
  if (!user) return res.status(401).json({ error: "Unauthorized" });

  const rawPath = req.query.path;
  const pathSegments = Array.isArray(rawPath)
    ? rawPath
    : rawPath
      ? rawPath.split("/")
      : (req.url ?? "").replace(/^\/api\/spotify\/?/, "").split("?")[0].split("/").filter(Boolean);
  const route = pathSegments.join("/");

  // Playback always runs on a real Spotify client (phone/tablet/desktop app) via
  // Spotify Connect, so the device's own quality setting — including lossless —
  // applies. Nothing here renders audio in the browser.

  // PUT /api/spotify/play
  // With wait_for_device the request holds open for a few seconds while the
  // Spotify app the client just deep-linked into comes online, then plays there.
  if (route === "play" && req.method === "PUT") {
    const { spotify_uri, device_id, offset, wait_for_device, source } = req.body as {
      spotify_uri?: string; device_id?: string; offset?: number; wait_for_device?: boolean;
      // Where the play started (a crate id, "search", "library", ...), kept as the pick's mode.
      source?: string;
    };
    if (!spotify_uri) return res.status(400).json({ error: "spotify_uri is required" });
    const position = typeof offset === "number" ? offset : undefined;
    try {
      if (wait_for_device) {
        await startPlaybackWhenReady(user.id, spotify_uri, position);
      } else {
        await startPlayback(user.id, spotify_uri, device_id, position);
      }
    } catch (err: unknown) {
      return sendPlayerError(res, err);
    }
    // Playback started, so count it. A failure here must not turn a successful
    // play into an error for the client.
    const target = parsePlayTarget(spotify_uri);
    if (target) {
      const mode = typeof source === "string" && source.trim() ? source.trim().slice(0, 100) : "play";
      try {
        await recordPlay(user.id, target, mode);
      } catch (err) {
        console.warn("Failed to record play", err);
      }
    }
    return res.status(204).end();
  }

  // PUT /api/spotify/seen — the player saw a new album or playlist playing.
  // Counts it as a pick unless it already has one in the replay window, which
  // catches plays started in the Spotify app, or whose play request was lost
  // when the page went to the background. The client sends this once per new
  // context, so the poll itself never writes.
  if (route === "seen" && req.method === "PUT") {
    const { context_uri, source } = req.body as { context_uri?: string; source?: string };
    const target = typeof context_uri === "string" ? parsePlayTarget(context_uri) : null;
    if (!target) return res.status(400).json({ error: "context_uri must be an album or playlist URI" });
    const mode = typeof source === "string" && source.trim() ? source.trim().slice(0, 100) : "spotify";
    try {
      const recorded = await recordPlay(user.id, target, mode);
      return res.json({ recorded });
    } catch (err) {
      console.warn("Failed to record seen play", err);
      return res.status(500).json({ error: "Failed to record play" });
    }
  }

  // GET /api/spotify/devices — Spotify Connect targets for playback
  if (route === "devices" && req.method === "GET") {
    try {
      const devices = await getDevices(user.id);
      return res.json({ devices });
    } catch (err: unknown) {
      return sendPlayerError(res, err);
    }
  }

  // GET /api/spotify/state — what the active device is currently playing
  if (route === "state" && req.method === "GET") {
    try {
      const state = await getPlaybackState(user.id);
      if (!state) return res.json({ playing: null });
      return res.json({
        playing: state.item
          ? {
              uri: state.item.uri,
              name: state.item.name,
              artist: state.item.artists.map((a) => a.name).join(", "),
              image_url: getBestImageUrl(state.item.album?.images ?? []),
              duration: state.item.duration_ms,
              position: state.progress_ms ?? 0,
              paused: !state.is_playing,
              // The album or playlist it's playing from, so the client can
              // count a play that started somewhere other than Crate.
              context_uri: state.context?.uri ?? null,
              // The album the track belongs to, so the client can open its
              // details pane straight from the player bar.
              album: state.item.album
                ? {
                    id: state.item.album.id,
                    name: state.item.album.name,
                    artist: state.item.album.artists.map((a) => a.name).join(", "),
                    image_url: getBestImageUrl(state.item.album.images ?? []),
                    uri: state.item.album.uri,
                    url: state.item.album.external_urls?.spotify ?? null,
                  }
                : null,
            }
          : null,
        device: state.device
          ? {
              id: state.device.id,
              name: state.device.name,
              type: state.device.type,
              volume_percent: state.device.volume_percent,
              supports_volume: state.device.supports_volume,
            }
          : null,
      });
    } catch (err: unknown) {
      return sendPlayerError(res, err);
    }
  }

  // PUT /api/spotify/control — transport commands against a Connect device
  if (route === "control" && req.method === "PUT") {
    const { action, device_id, value } = req.body as { action?: string; device_id?: string; value?: number };
    const allowed: PlayerAction[] = ["resume", "pause", "next", "previous", "seek", "volume"];
    if (!action || !allowed.includes(action as PlayerAction)) {
      return res.status(400).json({ error: `action must be one of: ${allowed.join(", ")}` });
    }
    try {
      await controlPlayback(user.id, action as PlayerAction, device_id, value);
      return res.status(204).end();
    } catch (err: unknown) {
      return sendPlayerError(res, err);
    }
  }

  // PUT /api/spotify/transfer — move what's playing to another device, same
  // track and position. Used by the device picker here and on the dashboard.
  if (route === "transfer" && req.method === "PUT") {
    const { device_id } = req.body as { device_id?: string };
    if (typeof device_id !== "string" || !device_id) return res.status(400).json({ error: "device_id is required" });
    try {
      await transferPlayback(user.id, device_id);
      return res.status(204).end();
    } catch (err: unknown) {
      return sendPlayerError(res, err);
    }
  }

  // GET /api/spotify/library
  if (route === "library" && req.method === "GET") {
    const limit = Math.min(parseInt(req.query.limit as string) || 50, 50);
    const offset = parseInt(req.query.offset as string) || 0;
    let data;
    try {
      data = await getSavedAlbums(user.id, limit, offset);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      const retryAfter = (err as { retryAfter?: number }).retryAfter;
      if (retryAfter) return res.status(429).json({ error: message, retryAfter });
      return res.status(502).json({ error: "Failed to fetch Spotify library", detail: message });
    }
    const existingItems = await getItems(user.id);
    const existingMap = new Map(existingItems.map((item) => [item.external_id, item.list_type]));
    const albums = data.items.map((saved) => ({
      spotify_id: saved.album.id,
      title: saved.album.name,
      artist: saved.album.artists.map((a) => a.name).join(", "),
      image_url: getBestImageUrl(saved.album.images),
      spotify_uri: saved.album.uri,
      spotify_url: saved.album.external_urls.spotify,
      total_tracks: saved.album.total_tracks,
      already_added: existingMap.get(saved.album.id) ?? null,
    }));
    return res.json({ albums, total: data.total, limit, offset });
  }

  // GET /api/spotify/playlists
  if (route === "playlists" && req.method === "GET") {
    const limit = Math.min(parseInt(req.query.limit as string) || 50, 50);
    const offset = parseInt(req.query.offset as string) || 0;
    let data;
    try {
      data = await getUserPlaylists(user.id, limit, offset);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      const retryAfter = (err as { retryAfter?: number }).retryAfter;
      if (retryAfter) return res.status(429).json({ error: message, retryAfter });
      return res.status(502).json({ error: "Failed to fetch playlists", detail: message });
    }
    // already_added is whether the playlist itself is saved to the library.
    const existingItems = await getItems(user.id);
    const existingMap = new Map(existingItems.map((item) => [item.external_id, item.list_type]));
    const playlists = data.items.map((pl) => ({
      id: pl.id,
      name: pl.name,
      image_url: getBestImageUrl(pl.images),
      track_count: pl.tracks.total,
      owner: pl.owner.display_name,
      uri: pl.uri,
      url: pl.external_urls?.spotify ?? `https://open.spotify.com/playlist/${pl.id}`,
      already_added: existingMap.get(pl.id) ?? null,
    }));
    return res.json({ playlists, total: data.total, limit, offset });
  }

  // GET /api/spotify/playlists/:id/albums
  if (pathSegments[0] === "playlists" && pathSegments[2] === "albums" && req.method === "GET") {
    const playlistId = pathSegments[1];
    if (!playlistId) return res.status(400).json({ error: "Missing playlist ID" });
    let rawAlbums;
    try {
      rawAlbums = await getPlaylistAlbums(user.id, playlistId);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      const retryAfter = (err as { retryAfter?: number }).retryAfter;
      if (retryAfter) return res.status(429).json({ error: message, retryAfter });
      return res.status(502).json({ error: "Failed to fetch playlist albums", detail: message });
    }
    const existingItems = await getItems(user.id);
    const existingMap = new Map(existingItems.map((item) => [item.external_id, item.list_type]));
    const albums = rawAlbums.map((album) => ({
      spotify_id: album.spotify_id,
      title: album.name,
      artist: album.artists.map((a) => a.name).join(", "),
      image_url: getBestImageUrl(album.images),
      spotify_uri: album.uri,
      spotify_url: album.external_urls.spotify,
      total_tracks: album.total_tracks,
      already_added: existingMap.get(album.spotify_id) ?? null,
    }));
    return res.json({ albums });
  }

  return res.status(404).json({ error: "Not found" });
}

/**
 * Player errors need the NO_DEVICE case distinguished so the client can prompt
 * the user to open Spotify instead of showing a generic failure.
 */
function sendPlayerError(res: VercelResponse, err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  if ((err as { code?: string }).code === "NO_DEVICE") {
    return res.status(404).json({ error: message, code: "NO_DEVICE" });
  }
  const retryAfter = (err as { retryAfter?: number }).retryAfter;
  if (retryAfter) return res.status(429).json({ error: message, retryAfter });
  return res.status(502).json({ error: message });
}
