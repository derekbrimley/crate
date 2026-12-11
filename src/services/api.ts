import type {
  Item,
  SpotifySearchResult,
  LibraryAlbum,
  SpotifyPlaylistInfo,
  PickHistoryEntry,
  CrateMeta,
  AppConfig,
  AlbumDetails,
  CrateDefinition,
  SpotifyDevice,
  PlaybackState,
  MediaType,
  FriendRecommendation,
} from "../types";
import { supabase } from "../lib/supabase";

const BASE = "/api";

/** The current access token, refreshed first if it has expired. */
export async function getAccessToken(): Promise<string | undefined> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return session?.access_token;
}

/**
 * With `accessToken` the fetch is issued synchronously, before this returns:
 * a request fired just before the page is backgrounded must not wait on
 * anything first, or it may never be sent.
 */
async function request<T>(
  path: string,
  options: RequestInit & { accessToken?: string } = {}
): Promise<T> {
  const { accessToken: given, ...init } = options;
  const token = given ?? (await getAccessToken());

  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });

  if (!res.ok) {
    const body = await res.text();
    // Surface the server's structured error (message + code) when there is one so
    // callers can branch on cases like NO_DEVICE instead of matching strings.
    let message = `API error ${res.status}: ${body}`;
    let code: string | undefined;
    try {
      const parsed = JSON.parse(body) as { error?: string; code?: string };
      if (parsed.error) message = parsed.error;
      code = parsed.code;
    } catch { /* non-JSON body — keep the raw text */ }
    throw Object.assign(new Error(message), { status: res.status, code });
  }

  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

// ── Albums ────────────────────────────────────────────────────────────────────

export async function getAlbums(listType?: "favorite" | "recommendation"): Promise<{ items: Item[] }> {
  const query = listType ? `?list_type=${listType}` : "";
  return request<{ items: Item[] }>(`/albums${query}`);
}

/** Returns the user's library row for a Spotify album or playlist id, or null if they don't have it. */
export async function lookupAlbum(externalId: string): Promise<{ item: Item | null }> {
  return request<{ item: Item | null }>(`/albums?external_id=${encodeURIComponent(externalId)}`);
}

export async function addAlbum(data: {
  spotify_id: string;
  title: string;
  artist: string;
  image_url?: string;
  spotify_uri?: string;
  spotify_url?: string;
  list_type: "favorite" | "recommendation";
  media_type?: MediaType;
  total_tracks?: number;
}): Promise<{ item: Item }> {
  return request<{ item: Item }>("/albums", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function deleteAlbum(id: number): Promise<void> {
  await request(`/albums/${id}`, { method: "DELETE" });
}

export async function promoteAlbum(id: number): Promise<void> {
  await request(`/albums/${id}`, { method: "POST" });
}

export async function searchSpotify(
  query: string
): Promise<{ albums: LibraryAlbum[] }> {
  return request<{ albums: LibraryAlbum[] }>(
    `/albums/search?q=${encodeURIComponent(query)}`
  );
}

export interface ArtistResult {
  id: string;
  name: string;
  image_url: string | null;
  genres: string[];
}

export async function searchArtists(query: string): Promise<{ artists: ArtistResult[] }> {
  return request<{ artists: ArtistResult[] }>(`/albums/search?type=artist&q=${encodeURIComponent(query)}`);
}

export async function getArtistAlbums(artistId: string): Promise<{ albums: LibraryAlbum[] }> {
  return request<{ albums: LibraryAlbum[] }>(`/albums/search?artist=${encodeURIComponent(artistId)}`);
}

/** Fills in missing album facts (release date, type, explicit, save date), a batch per request. */
export async function backfillMetadata(): Promise<{ updated: number }> {
  let updated = 0;
  // Bounded: an album Spotify never answers for stays "missing" and must not loop forever.
  for (let round = 0; round < 10; round++) {
    const r = await request<{ updated: number; remaining?: number }>("/albums/backfill", { method: "POST" });
    updated += r.updated;
    if (!r.remaining || r.updated === 0) break;
  }
  return { updated };
}

// ── Spotify Import ───────────────────────────────────────────────────────────

export async function getSpotifyLibrary(
  limit = 50,
  offset = 0
): Promise<{ albums: LibraryAlbum[]; total: number }> {
  return request<{ albums: LibraryAlbum[]; total: number }>(
    `/spotify/library?limit=${limit}&offset=${offset}`
  );
}

export async function getSpotifyPlaylists(
  limit = 50,
  offset = 0
): Promise<{ playlists: SpotifyPlaylistInfo[]; total: number }> {
  return request<{ playlists: SpotifyPlaylistInfo[]; total: number }>(
    `/spotify/playlists?limit=${limit}&offset=${offset}`
  );
}

/** Every playlist in the user's Spotify library, following pagination. */
export async function getAllSpotifyPlaylists(): Promise<SpotifyPlaylistInfo[]> {
  const all: SpotifyPlaylistInfo[] = [];
  for (;;) {
    const { playlists, total } = await getSpotifyPlaylists(50, all.length);
    all.push(...playlists);
    if (playlists.length === 0 || all.length >= total) return all;
  }
}

export async function getPlaylistAlbums(
  playlistId: string
): Promise<{ albums: LibraryAlbum[] }> {
  return request<{ albums: LibraryAlbum[] }>(
    `/spotify/playlists/${playlistId}/albums`
  );
}

export async function bulkAddAlbums(
  albums: SpotifySearchResult[],
  listType: "favorite" | "recommendation"
): Promise<{ added: number }> {
  return request<{ added: number }>("/albums/bulk", {
    method: "POST",
    body: JSON.stringify({
      albums: albums.map((a) => ({
        spotify_id: a.spotify_id,
        title: a.title,
        artist: a.artist,
        image_url: a.image_url,
        spotify_uri: a.spotify_uri,
        spotify_url: a.spotify_url,
      })),
      list_type: listType,
    }),
  });
}

// ── Album Details ────────────────────────────────────────────────────────────

export async function getAlbumDetails(
  spotifyId: string,
  mediaType: MediaType = "album"
): Promise<AlbumDetails> {
  const query = mediaType === "playlist" ? "?type=playlist" : "";
  return request<AlbumDetails>(`/albums/${spotifyId}${query}`);
}

// ── Crates / Picks ─────────────────────────────────────────────────────────

/** Crate definitions and play stats, without running any crates. */
export async function getCrateMeta(): Promise<CrateMeta> {
  return request<CrateMeta>("/crates");
}

/**
 * Claude's suggestions for new albums: for a crate (by id) or for Discover.
 * Slow (a Claude call plus Spotify searches), so callers cache the result.
 */
export async function getSuggestions(target: string): Promise<{ suggestions: Item[] }> {
  return request<{ suggestions: Item[] }>(`/crates?suggest=${encodeURIComponent(target)}`);
}

/**
 * `source` says where the play started (a crate id, "search", "library", ...).
 * The server records the pick when the URI belongs to a library item.
 */
export async function playOnSpotify(
  spotifyUri: string,
  deviceId?: string,
  positionOffset?: number,
  opts: { waitForDevice?: boolean; source?: string; accessToken?: string } = {}
): Promise<void> {
  await request("/spotify/play", {
    method: "PUT",
    accessToken: opts.accessToken,
    // keepalive lets the request survive the page being backgrounded, which is
    // exactly what happens when we deep-link into the Spotify app alongside it.
    keepalive: opts.waitForDevice,
    body: JSON.stringify({
      spotify_uri: spotifyUri,
      ...(deviceId ? { device_id: deviceId } : {}),
      ...(typeof positionOffset === "number" ? { offset: positionOffset } : {}),
      ...(opts.waitForDevice ? { wait_for_device: true } : {}),
      ...(opts.source ? { source: opts.source } : {}),
    }),
  });
}

/**
 * Tells the server an album or playlist is playing, so it counts as a pick if
 * nothing recorded it (started in the Spotify app, or the play request was lost).
 */
export async function reportNowPlaying(contextUri: string, source?: string): Promise<void> {
  await request("/spotify/seen", {
    method: "PUT",
    body: JSON.stringify({ context_uri: contextUri, ...(source ? { source } : {}) }),
  });
}

export async function getSpotifyDevices(): Promise<{ devices: SpotifyDevice[] }> {
  return request<{ devices: SpotifyDevice[] }>("/spotify/devices");
}

/** Move what's playing to another device, same track and position. */
export async function transferPlayback(deviceId: string): Promise<void> {
  await request("/spotify/transfer", { method: "PUT", body: JSON.stringify({ device_id: deviceId }) });
}

export async function getPlaybackState(): Promise<PlaybackState> {
  return request<PlaybackState>("/spotify/state");
}

export async function controlPlayback(
  action: "resume" | "pause" | "next" | "previous" | "seek" | "volume",
  deviceId?: string,
  value?: number
): Promise<void> {
  await request("/spotify/control", {
    method: "PUT",
    body: JSON.stringify({
      action,
      ...(deviceId ? { device_id: deviceId } : {}),
      ...(typeof value === "number" ? { value } : {}),
    }),
  });
}

export async function getHistory(
  limit = 50,
  offset = 0
): Promise<{ history: PickHistoryEntry[] }> {
  return request<{ history: PickHistoryEntry[] }>(
    `/picks?limit=${limit}&offset=${offset}`
  );
}

// ── Friend Recommendations ───────────────────────────────────────────────────

export async function sendRecommendation(data: {
  email: string;
  album: {
    title: string;
    creator: string;
    image_url: string | null;
    external_id: string;
    external_uri: string | null;
    external_url: string | null;
  };
}): Promise<{ recommendation: unknown }> {
  return request<{ recommendation: unknown }>("/recommendations", {
    method: "POST",
    body: JSON.stringify({ action: "send", ...data }),
  });
}

export async function getPendingRecommendations(limit = 4): Promise<{ recommendations: FriendRecommendation[] }> {
  return request<{ recommendations: FriendRecommendation[] }>(`/recommendations?limit=${limit}`);
}

export async function getRecentRecipients(): Promise<{ recipients: { display_name: string | null; email: string | null }[] }> {
  return request<{ recipients: { display_name: string | null; email: string | null }[] }>("/recommendations?type=recipients");
}

export async function actOnRecommendation(
  recId: number,
  action: "accept" | "dismiss"
): Promise<{ ok: true }> {
  return request<{ ok: true }>("/recommendations", {
    method: "POST",
    body: JSON.stringify({ action, rec_id: recId }),
  });
}

// ── Config ────────────────────────────────────────────────────────────────────

export async function updateConfig(
  updates: Partial<AppConfig>
): Promise<{ config: AppConfig }> {
  return request<{ config: AppConfig }>("/config", {
    method: "PATCH",
    body: JSON.stringify(updates),
  });
}

// ── Household tokens ──────────────────────────────────────────────────────────
// Bearer tokens for shared devices (the kitchen dashboard): read + play, no edit.

export interface HouseholdToken {
  id: number;
  name: string;
  scopes: string[];
  created_at: number;
  last_used_at: number | null;
}

export async function getHouseholdTokens(): Promise<{ tokens: HouseholdToken[] }> {
  return request<{ tokens: HouseholdToken[] }>("/config?household_tokens=1");
}

export async function createHouseholdToken(name: string): Promise<HouseholdToken & { token: string }> {
  return request<HouseholdToken & { token: string }>("/config?household_tokens=1", {
    method: "POST",
    body: JSON.stringify({ name }),
  });
}

export async function revokeHouseholdToken(id: number): Promise<void> {
  return request<void>(`/config?household_tokens=1&id=${id}`, { method: "DELETE" });
}

export async function saveCrates(crates: CrateDefinition[]): Promise<{ config: AppConfig }> {
  return request<{ config: AppConfig }>("/config", {
    method: "PATCH",
    body: JSON.stringify({ crates }),
  });
}
