# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What is s?

Crates is an intentional album picker web app. Users authenticate via Spotify OAuth (through Supabase), curate a library of albums and playlists (favorites + recommendations), and pick what to play from **crates** (user-defined sets: library filters plus records added or left out by hand), **search**, or **Discover** (recommendations, least-heard first). Crate and Discover pages list everything — each in its own sort (longest unplayed by default; also fewest/most plays, recently added, artist, or a weighted-random shuffle) — and can show Claude's suggestions for new albums (a per-crate toggle, and one on Discover). The redesign plan and its remaining steps are in `docs/superpowers/specs/2026-10-08-redesign-design.md`.

## Development Commands

```bash
npm run dev     # vercel dev — runs client + API functions together (requires Vercel CLI)
npm run build   # vite build — builds client only
```

`npm test` runs the Vitest suite (`lib/*.test.ts`, `src/lib/*.test.ts`). The project uses TypeScript throughout but has no linter set up.

## Architecture

Single Vercel project: React client (static) + serverless API functions in `api/`.

### Client (`src/`)
- **React 18 + TypeScript + Vite + Tailwind CSS**
- React Router v6 for routing
- Supabase client in `src/lib/supabase.ts` (uses `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`)
- `useAuth` hook manages Supabase session state, calls `POST /api/auth/sync` after Spotify OAuth
- `services/api.ts` attaches `Authorization: Bearer <token>` to every request (token from Supabase session)
- Pages: CratesIndex (`/`, home: every crate as a card, with a ▶ that plays the crate's top pick; `/crates` redirects here), CratePage (`/crates/:id`: top pick drawn large, sort and Edit in the section heading), Discover (`/discover`), Search (`/search?q=`: library matches, then Spotify albums / artists / your playlists), AddAlbums (`/import`: bulk import from your Spotify library and playlists; `/add` redirects to `/search`), Lists (`/library`: "Search Library" filter, with sort, list, group and rules in a Sort & filter sheet), History (profile menu), Login
- Bottom nav: **Crates · Discover · Search · Library**. Headers carry no search button.
- **Feedback**: `ToastProvider` (`src/contexts/Toast.tsx`) shows one toast above the player bar for failures (`toast.error(message, retry?)`) and undoable actions. Removing a record from the library is deferred until its Undo toast expires. In a crate, a favorite's sheet offers "Leave out of crate"; library removal of a favorite sits behind ⋯, while recommendations keep a one-tap Remove.
- **Starting playback**: `playAlbum(uri, offset, source, info)` shows `info` in the player bar as "Starting on <device>…" until Spotify reports that context (or 15s pass); `barVisible` says whether the bar is on screen. The details sheet closes when Play is pressed.
- **App icons** (CD half out of its case, in a wooden crate) are drawn in `scripts/icons/render-icons.mjs`, which writes the SVG sources and the PNGs in `public/` (`node scripts/icons/render-icons.mjs`). There are two sets: full color (`manifest.webmanifest`, `apple-touch-icon.png`) and grayscale `*-paper.png` for monochrome screens such as the Daylight (`manifest-paper.webmanifest`). The paper theme swaps the manifest and touch-icon links (index.html's head script and `applyTheme`), so installing from a paper screen gets the grayscale icon.
- Crate and Discover pages show the **whole** pool, ranked on the client (`lib/ranking.ts` → `useRankedPool`): playable items first, then items still in cooldown ("Recently played"). Each crate has a `sort` (`CrateSort`, picked from the sort menu in the crate header): Discover's is the `discover_sort` config key. Plain sorts are recomputed from play stats on each visit; `shuffle` is weighted-random (Discover with `DISCOVER_WEIGHTING`), frozen per page in `DataCache` for the session until reshuffled.

### API (`api/`)
- Vercel serverless functions — each file exports a default `handler(req, res)`
- **Hobby plan limit: 12 serverless functions per deployment.** When adding new endpoints, consolidate related routes into a single catch-all file (e.g. `[[...path]].ts`) instead of creating separate files.
- Auth: `lib/auth.ts` — verifies Bearer JWT via Supabase admin client, returns `public.users` row. Also accepts **household tokens** (`crate_hh_…`, `lib/householdTokens.ts`, table `household_tokens`): long-lived read+play tokens for shared devices such as the kitchen dashboard. `getAuthenticatedUser(header, scope)` takes the scope a route needs (`"read"`, `"play"`, or the default `"edit"`); a household token never satisfies `"edit"`, so any route that doesn't pass a scope rejects it. Tokens are created/revoked from the profile menu (Household Tokens) via `POST/DELETE /api/config?household_tokens=1`.
- Routes:
  - `api/auth/sync.ts` — POST: called after OAuth, upserts Spotify tokens into `public.users`
  - `api/albums/index.ts` — GET/POST library items (albums, or playlists with `media_type: "playlist"`)
  - `api/albums/search.ts` — GET Spotify search: `?q=` albums, `?q=&type=artist` artists, `?artist=<id>` one artist's albums. Playlist search covers only the user's own playlists, filtered client-side (`src/lib/playlistSearch.ts`) from `GET /api/spotify/playlists`; library matches are client-side too (`src/lib/librarySearch.ts`).
  - `api/albums/bulk.ts` — POST bulk-add albums
  - `api/albums/[id].ts` — DELETE item, POST promote to favorite, GET details (album: tracks + artist albums; `?type=playlist`: tracks + owner/description)
  - `api/spotify/[[...path]].ts` — Catch-all for Spotify routes:
    - `GET /api/spotify/library` — albums from user's Spotify library
    - `GET /api/spotify/playlists` — user's Spotify playlists
    - `GET /api/spotify/playlists/:id/albums` — albums from a specific playlist
    - `GET /api/spotify/devices` — available Spotify Connect devices
    - `GET /api/spotify/state` — current playback state (track + device)
    - `PUT /api/spotify/play` — start an album or playlist on a device, and record the pick (see below)
    - `PUT /api/spotify/control` — transport commands (resume/pause/next/previous/seek/volume)
    - `PUT /api/spotify/seen` — the player saw an album or playlist playing; records a pick if none is in the replay window
    - `PUT /api/spotify/transfer` — move what's playing to another device (`device_id`), same track and position; the player bar's device picker uses it
  - `api/crates/index.ts` — GET crate definitions + per-item play stats (what the client ranks from). Seeds crates on first load, converts older crate shapes (`normalizeCrates`) and deletes legacy dashboard config keys, saving the result. `?suggest=<crateId>|discover` returns Claude's new-album suggestions instead (`lib/suggestions.ts`). `?shelves=<n>` returns every crate as a shelf of up to n ranked picks (`lib/shelves.ts`), for the kitchen dashboard.
  - `api/picks/index.ts` — GET pick history
  - `api/config/index.ts` — GET/PATCH user config

### Shared library (`lib/`)
- `supabaseAdmin.ts` — Supabase service-role client (bypasses RLS; server-only)
- `auth.ts` — JWT verification helper used by all API routes
- `queries.ts` — All async Supabase DB queries
- `spotify.ts` — Spotify API wrapper with automatic token refresh
- `claude.ts` — Claude (Haiku 5.5, structured output) suggesting new albums for a taste + theme; `suggestions.ts` matches them to Spotify albums and drops ones already owned (`albumKey.ts`)
- `crates.ts` — The crate model, shared with the client: `CrateDefinition`, `cratePool` (what's in a crate), membership toggling, seeding, and `normalizeCrates` for older shapes. Every crate ranks with `DEFAULT_WEIGHTING`.
- `selection.ts` — Weighted random album selection; receives config as a parameter
- `ranking.ts` — Orders a whole pool for browsing (playable, then resting): `rankPool` (weighted-random), `sortPool` (a crate's `CrateSort`); `DISCOVER_WEIGHTING`
- `types.ts` — Shared DB row types

### Database (Supabase Postgres)
- `public.users` — Links `auth.users` (via `supabase_uid`) to Spotify tokens
- `public.items` — Albums and playlists (`media_type`) with `list_type` of `favorite` or `recommendation`. Playlists have no genres or release date, so year/genre filters never match them.
- `public.picks` — History of album selections with mode and optional context
- `public.user_config` — Per-user key/value settings (JSONB values)
- `get_pick_history` — Postgres function for the picks+items JOIN query

Row Level Security is enabled on all tables. API routes use the service role key (bypasses RLS).

### Key design notes
- **Playback is remote-only (Spotify Connect).** Crate never renders audio itself. This is deliberate: the Web Playback SDK caps at 256 kbps, so playing through a real Spotify client (phone/tablet/desktop app) is what allows the device's own quality setting — including lossless — to apply. Browser "Web Player" devices are filtered out everywhere, and there are no `open.spotify.com` fallbacks. Once something is playing, `usePlayer` acts as a remote control — polling `GET /api/spotify/state` and issuing `PUT /api/spotify/control` commands.
- **Starting an album has two paths, and never prompts the user.** If a Spotify app is already active, the album is handed straight to it. Otherwise `playAlbum` navigates to the `spotify:album:…` URI — which opens the Spotify app on whatever device the user is holding — and simultaneously fires `PUT /api/spotify/play` with `wait_for_device`. That request is `keepalive` (it must survive the browser being backgrounded) and the server polls devices for up to 8s, playing on the device that *appears* during the wait, since that's the app just woken. It falls back to an idle device only when exactly one exists; guessing among several risks playing in the wrong room.
- **Picks are recorded server-side, on play.** `PUT /api/spotify/play` records a pick whenever playback starts on a library item, whatever page started it; the client sends a `source` (a crate id, `search`, `library`, `history`, `now_playing`) that becomes the pick's `mode`. Replays of the same item within an hour aren't recorded again (`lib/plays.ts`), so starting several tracks of one album counts once. Two backstops catch plays that never reach that request (started in the Spotify app, or the request lost as the page went to the background): the player reports each new album/playlist context it sees playing to `PUT /api/spotify/seen` (once per change, so polling never writes), and `GET /api/crates` backfills listens from Spotify's recently-played list (`recordMissedListens`, mode `spotify`; needs the `user-read-recently-played` scope, so users who signed in before it was added must sign in again).
- **Spotify tokens** are stored in `public.users` and refreshed server-side by `lib/spotify.ts`. Supabase only provides the provider token at initial sign-in; after that, the server manages refresh independently.
- **Avoid a database write on every request.** Supabase archives WAL with `archive_timeout = 120`, so any write in a 2-minute window closes and archives a 16 MB WAL segment. A tiny write per poll (e.g. household token `last_used_at`) kept that going all day and drained the project's Disk IO budget; such bookkeeping is throttled (hourly) instead.
- **No in-memory caches** — serverless functions are stateless; config and Claude suggestion caches from the old Express server were removed.
- **`selectAlbums`** in `lib/selection.ts` takes a `SelectionConfig` parameter instead of fetching config internally.
- **Crates live in `user_config` under the `crates` key** as a JSON array. A crate is `(filter matches, favorites only unless include_recommendations) + include_ids − exclude_ids`. Filters let nothing in until they have a rule, so a crate with no rules is hand-picked only; the "Everything" rule (`field: "all"`) takes the whole library. Filter fields live in `lib/filters.ts`; Type, Explicit and Saved read album facts in `metadata` (`album_type`, `explicit`, `saved_at` = Spotify save date), filled at add time and by `POST /api/albums/backfill` (null once looked up and not found). Saved uses the earlier of `saved_at` and `added_at`; "Forgotten Favorites" is Saved > 365 days AND Last played > 180 days. "Add to crate" in the details pane toggles an item via `toggleMembership`. `ai_suggestions` shows Claude's picks on the crate page; Discover's switch is the `discover_ai_suggestions` config key. Suggestions are cached client-side for the session (each fetch is a paid Claude call).

## Environment

Copy `.env.example` to `.env.local`. Required variables:
- `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` — public, exposed to client build
- `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` — server-only
- `SPOTIFY_CLIENT_ID` + `SPOTIFY_CLIENT_SECRET` — for server-side token refresh
- `ANTHROPIC_API_KEY` — Claude album suggestions

## Supabase setup

In Supabase dashboard:
1. Authentication → Providers → Enable Spotify (add client_id, client_secret — scopes are passed from the client, not configured here)
2. Authentication → Settings → **disable "Enable email confirmations"** (required — otherwise new OAuth sign-ups hit an email rate limit error)
3. Copy the Callback URL shown on the Spotify provider page and register it in Spotify Developer Dashboard → your app → Redirect URIs
4. Authentication → URL Configuration → set Site URL to `http://localhost:3000`, add `http://localhost:3000/**` to Redirect URLs
5. Run the SQL schema (tables + RLS policies + `get_pick_history` function) from `supabase/schema.sql`

**Important:** `VITE_SUPABASE_URL` and `SUPABASE_URL` must be the bare project URL with no path — e.g. `https://yourproject.supabase.co`. Do not include `/auth/v1/callback` or any other path segment.
