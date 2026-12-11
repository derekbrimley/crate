import { supabaseAdmin } from "./supabaseAdmin";
import { isRepeatPlay, isUnrecordedListen, REPLAY_WINDOW_SECONDS, type ListenSession, type PlayTarget } from "./plays";
import { HOUSEHOLD_TOUCH_INTERVAL_SEC } from "./householdTokens";
import { isMissingMetadata } from "./filters";
import type { User, Item, Pick, LastPickInfo, FriendRecommendation } from "./types";

// ── Config ────────────────────────────────────────────────────────────────────

export async function getAllConfig(userId: number): Promise<Record<string, unknown>> {
  const { data } = await supabaseAdmin
    .from("user_config")
    .select("key, value")
    .eq("user_id", userId);

  const result: Record<string, unknown> = {};
  for (const row of data ?? []) {
    result[row.key] = row.value;
  }
  return result;
}

export async function setConfig(userId: number, key: string, value: unknown): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  await supabaseAdmin.from("user_config").upsert(
    { user_id: userId, key, value, updated_at: now },
    { onConflict: "user_id,key" }
  );
}

export async function deleteConfigKeys(userId: number, keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  await supabaseAdmin.from("user_config").delete().eq("user_id", userId).in("key", keys);
}

// ── Users ─────────────────────────────────────────────────────────────────────

export async function upsertUser(
  supabaseUid: string,
  displayName: string | null,
  email: string | null
): Promise<User> {
  const { data, error } = await supabaseAdmin
    .from("users")
    .upsert(
      { supabase_uid: supabaseUid, display_name: displayName, email },
      { onConflict: "supabase_uid" }
    )
    .select()
    .single();

  if (error) throw error;
  return data as User;
}

export async function saveSpotifyTokens(
  supabaseUid: string,
  spotifyId: string,
  displayName: string | null,
  accessToken: string,
  refreshToken: string,
  expiresAt: number
): Promise<void> {
  await supabaseAdmin
    .from("users")
    .update({
      spotify_id: spotifyId,
      display_name: displayName,
      spotify_access_token: accessToken,
      spotify_refresh_token: refreshToken,
      token_expires_at: expiresAt,
    })
    .eq("supabase_uid", supabaseUid);
}

export async function getUserById(id: number): Promise<User | null> {
  const { data } = await supabaseAdmin
    .from("users")
    .select("*")
    .eq("id", id)
    .single();
  return (data as User) ?? null;
}

export async function updateTokens(
  userId: number,
  accessToken: string,
  refreshToken: string,
  expiresAt: number
): Promise<void> {
  await supabaseAdmin
    .from("users")
    .update({
      spotify_access_token: accessToken,
      spotify_refresh_token: refreshToken,
      token_expires_at: expiresAt,
    })
    .eq("id", userId);
}

// ── Items ─────────────────────────────────────────────────────────────────────

export type MediaType = "album" | "playlist";

export async function addItem(
  userId: number,
  listType: "favorite" | "recommendation",
  title: string,
  creator: string,
  imageUrl: string | null,
  externalId: string,
  externalUri: string | null,
  externalUrl: string | null,
  metadata: Record<string, unknown> | null = null,
  mediaType: MediaType = "album"
): Promise<Item> {
  const now = Math.floor(Date.now() / 1000);
  const { data, error } = await supabaseAdmin
    .from("items")
    .upsert(
      {
        user_id: userId,
        media_type: mediaType,
        list_type: listType,
        title,
        creator,
        image_url: imageUrl,
        external_id: externalId,
        external_uri: externalUri,
        external_url: externalUrl,
        added_at: now,
        metadata,
      },
      { onConflict: "user_id,external_id,media_type" }
    )
    .select()
    .single();

  if (error) throw error;
  return data as Item;
}

export async function bulkAddItems(
  userId: number,
  listType: "favorite" | "recommendation",
  albums: {
    title: string;
    creator: string;
    image_url: string | null;
    external_id: string;
    external_uri: string | null;
    external_url: string | null;
    metadata?: Record<string, unknown> | null;
  }[]
): Promise<number> {
  if (albums.length === 0) return 0;

  const now = Math.floor(Date.now() / 1000);
  const rows = albums.map((a) => ({
    user_id: userId,
    media_type: "album" as const,
    list_type: listType,
    title: a.title,
    creator: a.creator,
    image_url: a.image_url,
    external_id: a.external_id,
    external_uri: a.external_uri,
    external_url: a.external_url,
    added_at: now,
    metadata: a.metadata ?? null,
  }));

  const { data, error } = await supabaseAdmin
    .from("items")
    .upsert(rows, { onConflict: "user_id,external_id,media_type" })
    .select("id");

  if (error) throw error;
  return data?.length ?? 0;
}

export async function getItems(
  userId: number,
  listType?: "favorite" | "recommendation"
): Promise<Item[]> {
  let query = supabaseAdmin
    .from("items")
    .select("*")
    .eq("user_id", userId)
    .order("added_at", { ascending: false });

  if (listType) {
    query = query.eq("list_type", listType);
  }

  const { data } = await query;
  return (data ?? []) as Item[];
}

/** Looks up a single library row by its Spotify album or playlist id, if the user has it. */
export async function getItemByExternalId(
  userId: number,
  externalId: string
): Promise<Item | null> {
  const { data } = await supabaseAdmin
    .from("items")
    .select("*")
    .eq("user_id", userId)
    .eq("external_id", externalId)
    .limit(1)
    .maybeSingle();

  return (data as Item | null) ?? null;
}

export async function deleteItem(userId: number, itemId: number): Promise<void> {
  await supabaseAdmin
    .from("items")
    .delete()
    .eq("id", itemId)
    .eq("user_id", userId);
}

export async function promoteItem(userId: number, itemId: number): Promise<void> {
  await supabaseAdmin
    .from("items")
    .update({ list_type: "favorite" })
    .eq("id", itemId)
    .eq("user_id", userId);
}

export async function updateItemListType(
  userId: number,
  itemId: number,
  listType: "favorite" | "recommendation"
): Promise<void> {
  await supabaseAdmin
    .from("items")
    .update({ list_type: listType })
    .eq("id", itemId)
    .eq("user_id", userId);
}

// ── Picks ─────────────────────────────────────────────────────────────────────

export async function recordPick(
  userId: number,
  itemId: number,
  mode: string,
  context: string | null = null,
  pickedAt?: number
): Promise<Pick> {
  const now = pickedAt ?? Math.floor(Date.now() / 1000);
  const { data, error } = await supabaseAdmin
    .from("picks")
    .insert({ user_id: userId, item_id: itemId, mode, context, picked_at: now })
    .select()
    .single();

  if (error) throw error;
  return data as Pick;
}

/**
 * Records a pick for the library item behind a Spotify album or playlist id,
 * if the user has one. Returns false when there's no such item, or when the
 * item was already picked within the replay window.
 */
export async function recordPlay(
  userId: number,
  target: PlayTarget,
  mode: string
): Promise<boolean> {
  const { data: item } = await supabaseAdmin
    .from("items")
    .select("id")
    .eq("user_id", userId)
    .eq("external_id", target.externalId)
    .eq("media_type", target.mediaType)
    .limit(1)
    .maybeSingle();
  if (!item) return false;

  const { data: last } = await supabaseAdmin
    .from("picks")
    .select("picked_at")
    .eq("user_id", userId)
    .eq("item_id", item.id)
    .order("picked_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const now = Math.floor(Date.now() / 1000);
  if (isRepeatPlay(last?.picked_at ?? null, now)) return false;

  await recordPick(userId, item.id, mode);
  return true;
}

/**
 * Records a pick for each listen of a library item that has none yet, dated
 * when the listen started. Catches plays that never went through
 * PUT /api/spotify/play: started in the Spotify app itself, or whose play
 * request was lost. Reads only, unless something is missing. Returns how many
 * picks were added.
 */
export async function recordMissedListens(
  userId: number,
  sessions: ListenSession[],
  mode: string
): Promise<number> {
  if (sessions.length === 0) return 0;
  const ids = [...new Set(sessions.map((s) => s.target.externalId))];
  const { data: items, error } = await supabaseAdmin
    .from("items")
    .select("id, external_id, media_type")
    .eq("user_id", userId)
    .in("external_id", ids);
  if (error) throw error;
  const itemFor = (t: PlayTarget) =>
    (items ?? []).find((i) => i.external_id === t.externalId && i.media_type === t.mediaType);

  const owned = sessions
    .map((s) => ({ session: s, item: itemFor(s.target) }))
    .filter((x): x is { session: ListenSession; item: { id: number; external_id: string; media_type: string } } => !!x.item);
  if (owned.length === 0) return 0;

  const since = Math.min(...owned.map((x) => x.session.startedAt)) - REPLAY_WINDOW_SECONDS;
  const { data: picks, error: picksError } = await supabaseAdmin
    .from("picks")
    .select("item_id, picked_at")
    .eq("user_id", userId)
    .in("item_id", [...new Set(owned.map((x) => x.item.id))])
    .gte("picked_at", since);
  if (picksError) throw picksError;

  const times = new Map<number, number[]>();
  for (const p of picks ?? []) times.set(p.item_id, [...(times.get(p.item_id) ?? []), p.picked_at]);

  const rows: { user_id: number; item_id: number; mode: string; context: null; picked_at: number }[] = [];
  for (const { session, item } of owned) {
    const known = times.get(item.id) ?? [];
    if (!isUnrecordedListen(session, known)) continue;
    rows.push({ user_id: userId, item_id: item.id, mode, context: null, picked_at: session.startedAt });
    times.set(item.id, [...known, session.startedAt]);
  }
  if (rows.length === 0) return 0;
  const { error: insertError } = await supabaseAdmin.from("picks").insert(rows);
  if (insertError) throw insertError;
  return rows.length;
}

export async function getPickHistory(
  userId: number,
  limit = 100,
  offset = 0
): Promise<unknown[]> {
  const { data, error } = await supabaseAdmin.rpc("get_pick_history", {
    p_user_id: userId,
    p_limit: limit,
    p_offset: offset,
  });

  if (error) throw error;
  return data ?? [];
}

export async function getLastPicksForUser(userId: number): Promise<LastPickInfo[]> {
  const { data, error } = await supabaseAdmin.rpc("get_last_picks_for_user", {
    p_user_id: userId,
  });
  if (error) throw error;
  return (data ?? []) as LastPickInfo[];
}

// ── Friend Recommendations ───────────────────────────────────────────────────

export async function getUserByEmail(email: string): Promise<User | null> {
  const { data } = await supabaseAdmin
    .from("users")
    .select("*")
    .eq("email", email.toLowerCase().trim())
    .single();
  return (data as User) ?? null;
}

export async function sendFriendRecommendation(
  senderId: number,
  senderDisplayName: string | null,
  senderEmail: string | null,
  recipientId: number,
  album: {
    title: string;
    creator: string;
    image_url: string | null;
    external_id: string;
    external_uri: string | null;
    external_url: string | null;
    metadata?: Record<string, unknown> | null;
  }
): Promise<FriendRecommendation> {
  const now = Math.floor(Date.now() / 1000);
  const { data, error } = await supabaseAdmin
    .from("friend_recommendations")
    .insert({
      sender_id: senderId,
      recipient_id: recipientId,
      title: album.title,
      creator: album.creator,
      image_url: album.image_url,
      external_id: album.external_id,
      external_uri: album.external_uri,
      external_url: album.external_url,
      metadata: album.metadata ?? null,
      status: "pending",
      sent_at: now,
      sender_display_name: senderDisplayName,
      sender_email: senderEmail,
    })
    .select()
    .single();

  if (error) throw error;
  return data as FriendRecommendation;
}

export async function getPendingFriendRecommendations(
  recipientId: number,
  limit = 4
): Promise<FriendRecommendation[]> {
  const { data } = await supabaseAdmin
    .from("friend_recommendations")
    .select("*")
    .eq("recipient_id", recipientId)
    .eq("status", "pending")
    .order("sent_at", { ascending: false })
    .limit(limit);
  return (data ?? []) as FriendRecommendation[];
}

export async function updateFriendRecommendationStatus(
  recipientId: number,
  recId: number,
  status: "accepted" | "dismissed"
): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  await supabaseAdmin
    .from("friend_recommendations")
    .update({ status, acted_at: now })
    .eq("id", recId)
    .eq("recipient_id", recipientId);
}

export async function getRecentRecipients(
  senderId: number
): Promise<{ display_name: string | null; email: string | null }[]> {
  const { data } = await supabaseAdmin
    .from("friend_recommendations")
    .select("recipient_id")
    .eq("sender_id", senderId)
    .order("sent_at", { ascending: false });

  if (!data || data.length === 0) return [];

  const seen = new Set<number>();
  const uniqueIds: number[] = [];
  for (const r of data) {
    if (!seen.has(r.recipient_id)) {
      seen.add(r.recipient_id);
      uniqueIds.push(r.recipient_id);
    }
  }

  const { data: users } = await supabaseAdmin
    .from("users")
    .select("display_name, email")
    .in("id", uniqueIds);

  return (users ?? []) as { display_name: string | null; email: string | null }[];
}

export async function getSentRecommendationsForAlbum(
  senderId: number,
  externalId: string
): Promise<{ recipient_name: string | null; recipient_email: string | null; sent_at: number; status: string }[]> {
  const { data } = await supabaseAdmin
    .from("friend_recommendations")
    .select("recipient_id, sent_at, status")
    .eq("sender_id", senderId)
    .eq("external_id", externalId)
    .order("sent_at", { ascending: false });

  if (!data || data.length === 0) return [];

  const recipientIds = [...new Set(data.map((r) => r.recipient_id))];
  const { data: users } = await supabaseAdmin
    .from("users")
    .select("id, display_name, email")
    .in("id", recipientIds);

  const userMap = new Map<number, { display_name: string | null; email: string | null }>();
  for (const u of users ?? []) {
    userMap.set(u.id, { display_name: u.display_name, email: u.email });
  }

  return data.map((r) => {
    const recipient = userMap.get(r.recipient_id);
    return {
      recipient_name: recipient?.display_name ?? null,
      recipient_email: recipient?.email ?? null,
      sent_at: r.sent_at,
      status: r.status,
    };
  });
}

export async function updateItemMetadata(
  userId: number,
  itemId: number,
  metadata: Record<string, unknown>
): Promise<void> {
  const { error } = await supabaseAdmin
    .from("items")
    .update({ metadata })
    .eq("user_id", userId)
    .eq("id", itemId);
  if (error) throw error;
}

export async function getItemsMissingMetadata(userId: number): Promise<Item[]> {
  const { data, error } = await supabaseAdmin
    .from("items")
    .select("*")
    .eq("user_id", userId)
    .eq("media_type", "album");
  if (error) throw error;
  const items = (data ?? []) as Item[];
  return items.filter(isMissingMetadata);
}

// ── Household tokens ──────────────────────────────────────────────────────────

export interface HouseholdTokenRow {
  id: number;
  user_id: number;
  name: string;
  scopes: string[];
  created_at: number;
  last_used_at: number | null;
}

export async function findHouseholdToken(
  tokenHash: string
): Promise<(HouseholdTokenRow & { user: User }) | null> {
  const { data } = await supabaseAdmin
    .from("household_tokens")
    .select("id, user_id, name, scopes, created_at, last_used_at, user:users(*)")
    .eq("token_hash", tokenHash)
    .maybeSingle();
  if (!data) return null;
  const row = data as unknown as HouseholdTokenRow & { user: User | User[] | null };
  const user = Array.isArray(row.user) ? row.user[0] : row.user;
  if (!user) return null;
  return { ...row, user };
}

export async function touchHouseholdToken(id: number): Promise<void> {
  try {
    const now = Math.floor(Date.now() / 1000);
    // The filter keeps concurrent requests from each writing the same hour.
    await supabaseAdmin
      .from("household_tokens")
      .update({ last_used_at: now })
      .eq("id", id)
      .or(`last_used_at.is.null,last_used_at.lte.${now - HOUSEHOLD_TOUCH_INTERVAL_SEC}`);
  } catch {
    // last_used_at is informational; never fail a request over it
  }
}

export async function createHouseholdToken(
  userId: number,
  name: string,
  tokenHash: string,
  scopes: string[]
): Promise<HouseholdTokenRow> {
  const { data, error } = await supabaseAdmin
    .from("household_tokens")
    .insert({ user_id: userId, name, token_hash: tokenHash, scopes })
    .select("id, user_id, name, scopes, created_at, last_used_at")
    .single();
  if (error) throw new Error(error.message);
  return data as HouseholdTokenRow;
}

export async function listHouseholdTokens(userId: number): Promise<HouseholdTokenRow[]> {
  const { data } = await supabaseAdmin
    .from("household_tokens")
    .select("id, user_id, name, scopes, created_at, last_used_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  return (data as HouseholdTokenRow[] | null) ?? [];
}

export async function revokeHouseholdToken(userId: number, id: number): Promise<void> {
  await supabaseAdmin.from("household_tokens").delete().eq("user_id", userId).eq("id", id);
}
