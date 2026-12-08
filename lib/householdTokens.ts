// Household tokens are bearer tokens for shared devices, such as the kitchen
// dashboard, that may read crates and start playback but never edit. They are
// recognisable by prefix so a Supabase JWT and a household token can share the
// same Authorization header. Pure helpers only; the DB side is in queries.ts.
import { createHash, randomBytes } from "crypto";

export const HOUSEHOLD_PREFIX = "crate_hh_";

// What a route needs. "edit" is the default and only a signed-in session has it.
export type AuthScope = "read" | "play" | "edit";

export const HOUSEHOLD_SCOPES: AuthScope[] = ["read", "play"];

export function generateHouseholdToken(): string {
  return HOUSEHOLD_PREFIX + randomBytes(24).toString("hex");
}

export function isHouseholdToken(token: string): boolean {
  return token.startsWith(HOUSEHOLD_PREFIX) && token.length > HOUSEHOLD_PREFIX.length + 16;
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function scopeAllows(scopes: string[], required: AuthScope): boolean {
  if (required === "edit") return scopes.includes("edit");
  return scopes.includes(required);
}

// last_used_at only feeds the "last used <date>" line in Household Tokens, so
// it needs no more than hourly precision. Writing it on every request kept the
// database writing all day while the kitchen tablet polled, and each write
// window forces Supabase to close and archive a 16 MB WAL segment, which is
// what drained the project's Disk IO budget. Touch at most once an hour.
export const HOUSEHOLD_TOUCH_INTERVAL_SEC = 60 * 60;

export function shouldTouchHouseholdToken(
  lastUsedAt: number | null,
  nowSec: number = Math.floor(Date.now() / 1000)
): boolean {
  return lastUsedAt == null || nowSec - lastUsedAt >= HOUSEHOLD_TOUCH_INTERVAL_SEC;
}
