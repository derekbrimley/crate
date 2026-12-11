import { describe, it, expect } from "vitest";
import { parsePlayTarget, isRepeatPlay, REPLAY_WINDOW_SECONDS, listenSessions, isUnrecordedListen } from "./plays";

describe("parsePlayTarget", () => {
  it("reads album and playlist URIs", () => {
    expect(parsePlayTarget("spotify:album:4aawyAB9vmqN3uQ7FjRGTy")).toEqual({
      mediaType: "album",
      externalId: "4aawyAB9vmqN3uQ7FjRGTy",
    });
    expect(parsePlayTarget("spotify:playlist:37i9dQZF1DXcBWIGoYBM5M")).toEqual({
      mediaType: "playlist",
      externalId: "37i9dQZF1DXcBWIGoYBM5M",
    });
  });

  it("ignores anything that isn't an album or playlist", () => {
    expect(parsePlayTarget("spotify:track:abc")).toBeNull();
    expect(parsePlayTarget("spotify:artist:abc")).toBeNull();
    expect(parsePlayTarget("https://open.spotify.com/album/abc")).toBeNull();
    expect(parsePlayTarget("")).toBeNull();
  });
});

describe("isRepeatPlay", () => {
  const now = 1_000_000;

  it("counts a first play", () => {
    expect(isRepeatPlay(null, now)).toBe(false);
  });

  it("skips a replay inside the window", () => {
    expect(isRepeatPlay(now - 60, now)).toBe(true);
  });

  it("counts a replay once the window has passed", () => {
    expect(isRepeatPlay(now - REPLAY_WINDOW_SECONDS, now)).toBe(false);
  });
});

describe("listenSessions", () => {
  const A = "spotify:album:aaa";
  const B = "spotify:album:bbb";

  it("groups consecutive tracks of one album into one listen", () => {
    const sessions = listenSessions([
      { playedAt: 300, contextUri: A },
      { playedAt: 100, contextUri: A },
      { playedAt: 200, contextUri: A },
    ]);
    expect(sessions).toEqual([
      { target: { mediaType: "album", externalId: "aaa" }, startedAt: 100, endedAt: 300 },
    ]);
  });

  it("splits when something else plays in between", () => {
    const sessions = listenSessions([
      { playedAt: 100, contextUri: A },
      { playedAt: 200, contextUri: B },
      { playedAt: 300, contextUri: null },
      { playedAt: 400, contextUri: A },
    ]);
    expect(sessions.map((s) => [s.target.externalId, s.startedAt, s.endedAt])).toEqual([
      ["aaa", 100, 100],
      ["bbb", 200, 200],
      ["aaa", 400, 400],
    ]);
  });

  it("skips tracks with no album or playlist context", () => {
    expect(listenSessions([
      { playedAt: 100, contextUri: null },
      { playedAt: 200, contextUri: "spotify:artist:xyz" },
    ])).toEqual([]);
  });
});

describe("isUnrecordedListen", () => {
  const session = { target: { mediaType: "album" as const, externalId: "a" }, startedAt: 10_000, endedAt: 12_000 };

  it("needs a pick when none is near", () => {
    expect(isUnrecordedListen(session, [])).toBe(true);
    expect(isUnrecordedListen(session, [10_000 - REPLAY_WINDOW_SECONDS - 1])).toBe(true);
    expect(isUnrecordedListen(session, [12_001])).toBe(true);
  });

  it("is covered by a pick made as the album started", () => {
    expect(isUnrecordedListen(session, [9_800])).toBe(false);
  });

  it("is covered by a pick made while it played", () => {
    expect(isUnrecordedListen(session, [11_000])).toBe(false);
  });
});
