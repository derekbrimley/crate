/**
 * Every successful play of a library item counts as a pick, whichever page
 * started it. Picks are recorded server-side in PUT /api/spotify/play so no
 * page can forget to report one, and so search results — which don't know
 * the library row id — still count.
 */

export interface PlayTarget {
  mediaType: "album" | "playlist";
  externalId: string;
}

/** Parses a `spotify:album:<id>` or `spotify:playlist:<id>` context URI. */
export function parsePlayTarget(uri: string): PlayTarget | null {
  const match = /^spotify:(album|playlist):([A-Za-z0-9]+)$/.exec(uri);
  if (!match) return null;
  return { mediaType: match[1] as PlayTarget["mediaType"], externalId: match[2] };
}

/**
 * Starting several tracks of one album in a row (from its track list) is one
 * listen, not several. A play within this window of the item's previous pick
 * isn't recorded again.
 */
export const REPLAY_WINDOW_SECONDS = 60 * 60;

export function isRepeatPlay(lastPickedAt: number | null, now: number): boolean {
  return lastPickedAt !== null && now - lastPickedAt < REPLAY_WINDOW_SECONDS;
}

/** One track from Spotify's recently-played list, reduced to what counts plays. */
export interface RecentTrack {
  /** Unix seconds. */
  playedAt: number;
  /** The album or playlist it was played from; null for radio, liked songs, etc. */
  contextUri: string | null;
}

/** A run of consecutive tracks from one album or playlist: one listen. */
export interface ListenSession {
  target: PlayTarget;
  startedAt: number;
  endedAt: number;
}

/**
 * Groups recently played tracks into listens. Consecutive tracks from the same
 * album or playlist are one listen; anything else in between ends it. Tracks
 * may come in any order. Listens are returned oldest first.
 */
export function listenSessions(tracks: RecentTrack[]): ListenSession[] {
  const sorted = [...tracks].sort((a, b) => a.playedAt - b.playedAt);
  const sessions: ListenSession[] = [];
  let current: (ListenSession & { uri: string }) | null = null;
  for (const t of sorted) {
    const target = t.contextUri ? parsePlayTarget(t.contextUri) : null;
    if (current && target && t.contextUri === current.uri) {
      current.endedAt = t.playedAt;
      continue;
    }
    if (current) sessions.push({ target: current.target, startedAt: current.startedAt, endedAt: current.endedAt });
    current = target && t.contextUri
      ? { uri: t.contextUri, target, startedAt: t.playedAt, endedAt: t.playedAt }
      : null;
  }
  if (current) sessions.push({ target: current.target, startedAt: current.startedAt, endedAt: current.endedAt });
  return sessions;
}

/**
 * Whether a listen still needs a pick: no pick of the item falls within the
 * replay window before it started, or while it played. (Spotify stamps a track
 * when it finishes, so a pick made when the album started lands before the
 * listen's first timestamp.)
 */
export function isUnrecordedListen(session: ListenSession, pickTimes: number[]): boolean {
  return !pickTimes.some(
    (t) => t >= session.startedAt - REPLAY_WINDOW_SECONDS && t <= session.endedAt
  );
}
