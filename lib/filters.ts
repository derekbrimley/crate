import type { Item } from "./types";

export type FieldKey =
  | "all" | "year" | "genre" | "artist" | "type" | "explicit" | "list" | "plays" | "last_played" | "saved";

export interface FilterRule {
  id: string;
  field: FieldKey;
  operator: string;
  value: string;
  value2?: string;
}

export interface PickStat {
  pickCount: number;
  lastPickedTs: number | null;
}

// Multi-value genre rules ("is any of") store their genres joined by this
// separator so the rule stays a flat string. Pipe is safe — genres don't use it.
export const MULTI_SEP = "|";

interface FieldDef {
  label: string;
  operators: { key: string; label: string }[];
  valueType: "number" | "text" | "genre" | "list" | "type";
  needsValue2?: (op: string) => boolean;
  // Operators that need no value at all (e.g. "never played").
  needsValue?: (op: string) => boolean;
}

export const FIELD_DEFS: Record<FieldKey, FieldDef> = {
  // Matches every record. A crate's filters let nothing in until they have a
  // rule, so "Everything" is how a crate takes the whole library (or, with
  // recommendations off, every favorite).
  all: {
    label: "Everything",
    operators: [{ key: "is", label: "in my library" }],
    valueType: "text",
    needsValue: () => false,
  },
  year: {
    label: "Year",
    operators: [
      { key: "is", label: "is" },
      { key: "between", label: "is between" },
      { key: "before", label: "before" },
      { key: "after", label: "after" },
    ],
    valueType: "number",
    needsValue2: (op) => op === "between",
  },
  genre: {
    label: "Genre",
    operators: [
      { key: "is", label: "is" },
      { key: "is_not", label: "is not" },
      { key: "is_any_of", label: "is any of" },
    ],
    valueType: "genre",
  },
  artist: {
    label: "Artist",
    operators: [
      { key: "is", label: "is" },
      { key: "contains", label: "contains" },
    ],
    valueType: "text",
  },
  // Spotify's album_type ("album", "single" or "compilation"), or "playlist".
  // Records with no stored type never match "is" and always match "is not".
  type: {
    label: "Type",
    operators: [
      { key: "is", label: "is" },
      { key: "is_not", label: "is not" },
    ],
    valueType: "type",
  },
  // Whether any track is marked explicit. Records with no stored answer
  // (playlists, or albums not yet backfilled) match neither operator.
  explicit: {
    label: "Explicit",
    operators: [
      { key: "no", label: "no (clean)" },
      { key: "yes", label: "yes" },
    ],
    valueType: "text",
    needsValue: () => false,
  },
  list: {
    label: "List",
    operators: [{ key: "is", label: "is" }],
    valueType: "list",
  },
  plays: {
    label: "Plays",
    operators: [
      { key: "gte", label: "≥" },
      { key: "lte", label: "≤" },
      { key: "is", label: "is" },
    ],
    valueType: "number",
  },
  last_played: {
    label: "Last played",
    operators: [
      { key: "more_than_days_ago", label: "more than (days) ago" },
      { key: "within_days", label: "within (days)" },
      { key: "never", label: "never played" },
    ],
    valueType: "number",
    needsValue: (op) => op !== "never",
  },
  // When it entered your collection: saved to your Spotify library, or added
  // to Crate, whichever came first.
  saved: {
    label: "Saved",
    operators: [
      { key: "more_than_days_ago", label: "more than (days) ago" },
      { key: "within_days", label: "within (days)" },
    ],
    valueType: "number",
  },
};

export const TYPE_OPTIONS: { value: string; label: string }[] = [
  { value: "album", label: "Album" },
  { value: "compilation", label: "Compilation" },
  { value: "single", label: "Single / EP" },
  { value: "playlist", label: "Playlist" },
];

function parseMeta(item: Item): Record<string, unknown> {
  const m = item.metadata;
  if (!m) return {};
  if (typeof m === "string") {
    try {
      return JSON.parse(m) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return m;
}

export function getItemYear(item: Item): number | null {
  const rd = parseMeta(item).release_date as string | undefined;
  if (!rd || rd.length < 4) return null;
  const y = parseInt(rd.slice(0, 4), 10);
  return Number.isFinite(y) ? y : null;
}

export function getItemGenres(item: Item): string[] {
  const g = parseMeta(item).genres;
  return Array.isArray(g) ? (g as string[]) : [];
}

export function getItemType(item: Item): string | null {
  if (item.media_type === "playlist") return "playlist";
  const t = parseMeta(item).album_type;
  return typeof t === "string" ? t : null;
}

export function getItemExplicit(item: Item): boolean | null {
  const e = parseMeta(item).explicit;
  return typeof e === "boolean" ? e : null;
}

/** Unix seconds: the Spotify save date or the Crate add date, whichever is earlier. */
export function getItemSavedTs(item: Item): number {
  const savedAt = parseMeta(item).saved_at;
  const spotifyTs = typeof savedAt === "string" ? Date.parse(savedAt) / 1000 : NaN;
  return Number.isFinite(spotifyTs) ? Math.min(spotifyTs, item.added_at) : item.added_at;
}

/** Album facts the backfill fills in. Each is null once looked for and not found. */
export const BACKFILL_KEYS = ["release_date", "total_tracks", "album_type", "explicit", "saved_at"] as const;

/** An album the backfill hasn't looked up every fact for yet. */
export function isMissingMetadata(item: Item): boolean {
  if (item.media_type === "playlist") return false;
  const m = parseMeta(item);
  return BACKFILL_KEYS.some((k) => m[k] === undefined);
}

export function makeRuleId(seed: number): string {
  return `rule-${seed}`;
}

export function ruleIsComplete(rule: FilterRule): boolean {
  const def = FIELD_DEFS[rule.field];
  const valueOptional = def.needsValue ? !def.needsValue(rule.operator) : false;
  if (!valueOptional && rule.value.trim() === "") return false;
  if (def.needsValue2?.(rule.operator) && (rule.value2 ?? "").trim() === "") {
    return false;
  }
  return true;
}

function evaluate(item: Item, rule: FilterRule, pickStats: Map<number, PickStat>): boolean {
  switch (rule.field) {
    case "all":
      return true;
    case "year": {
      const y = getItemYear(item);
      if (y === null) return false;
      const v = parseInt(rule.value, 10);
      if (Number.isNaN(v)) return false;
      if (rule.operator === "is") return y === v;
      if (rule.operator === "before") return y < v;
      if (rule.operator === "after") return y > v;
      if (rule.operator === "between") {
        const v2 = parseInt(rule.value2 ?? "", 10);
        if (Number.isNaN(v2)) return false;
        const lo = Math.min(v, v2);
        const hi = Math.max(v, v2);
        return y >= lo && y <= hi;
      }
      return false;
    }
    case "genre": {
      const genres = getItemGenres(item).map((g) => g.toLowerCase());
      if (rule.operator === "is_any_of") {
        const targets = rule.value
          .split(MULTI_SEP)
          .map((g) => g.trim().toLowerCase())
          .filter(Boolean);
        return targets.some((t) => genres.includes(t));
      }
      const target = rule.value.toLowerCase();
      const has = genres.includes(target);
      return rule.operator === "is_not" ? !has : has;
    }
    case "artist": {
      const a = item.creator.toLowerCase();
      const target = rule.value.toLowerCase();
      return rule.operator === "contains" ? a.includes(target) : a === target;
    }
    case "type": {
      const has = getItemType(item) === rule.value;
      return rule.operator === "is_not" ? !has : has;
    }
    case "explicit": {
      const explicit = getItemExplicit(item);
      if (explicit === null) return false;
      return rule.operator === "yes" ? explicit : !explicit;
    }
    case "list":
      return item.list_type === rule.value;
    case "plays": {
      const count = pickStats.get(item.id)?.pickCount ?? 0;
      const v = parseInt(rule.value, 10);
      if (rule.operator === "gte") return count >= v;
      if (rule.operator === "lte") return count <= v;
      if (rule.operator === "is") return count === v;
      return false;
    }
    case "last_played": {
      const lastTs = pickStats.get(item.id)?.lastPickedTs ?? null;
      if (rule.operator === "never") return lastTs === null;
      if (lastTs === null) {
        // Never played: counts as "more than ago" (infinitely long), never "within".
        return rule.operator === "more_than_days_ago";
      }
      const days = parseInt(rule.value, 10);
      if (Number.isNaN(days)) return false;
      const daysSince = (Date.now() / 1000 - lastTs) / 86400;
      if (rule.operator === "more_than_days_ago") return daysSince > days;
      if (rule.operator === "within_days") return daysSince <= days;
      return false;
    }
    case "saved": {
      const days = parseInt(rule.value, 10);
      if (Number.isNaN(days)) return false;
      const daysSince = (Date.now() / 1000 - getItemSavedTs(item)) / 86400;
      if (rule.operator === "more_than_days_ago") return daysSince > days;
      if (rule.operator === "within_days") return daysSince <= days;
      return false;
    }
    default:
      return false;
  }
}

export function applyFilters(
  items: Item[],
  rules: FilterRule[],
  matchMode: "AND" | "OR",
  pickStats: Map<number, PickStat>
): Item[] {
  const active = rules.filter(ruleIsComplete);
  if (active.length === 0) return items;
  return items.filter((item) => {
    if (matchMode === "AND") return active.every((r) => evaluate(item, r, pickStats));
    return active.some((r) => evaluate(item, r, pickStats));
  });
}

// ── Plain-words descriptions ───────────────────────────────────────────────

/** 365 → "a year", 180 → "6 months", 14 → "2 weeks", 10 → "10 days". */
export function describeDays(raw: string): string {
  const days = Number(raw);
  if (!Number.isFinite(days) || days <= 0) return `${raw} days`;
  const unit = (n: number, one: string, many: string) => (n === 1 ? `a ${one}` : `${n} ${many}`);
  if (days % 365 === 0) return unit(days / 365, "year", "years");
  if (days % 30 === 0) return unit(days / 30, "month", "months");
  if (days % 7 === 0) return unit(days / 7, "week", "weeks");
  return days === 1 ? "a day" : `${days} days`;
}

function listWords(values: string[], joiner: "and" | "or"): string {
  if (values.length <= 1) return values[0] ?? "";
  return `${values.slice(0, -1).join(", ")} ${joiner} ${values[values.length - 1]}`;
}

const TYPE_PLURALS: Record<string, string> = {
  album: "albums",
  compilation: "compilations",
  single: "singles or EPs",
  playlist: "playlists",
};

/**
 * One rule as a phrase that follows a noun: "saved more than a year ago",
 * "tagged jazz or soul". Null for an incomplete rule or the Everything rule.
 */
export function describeRule(rule: FilterRule): string | null {
  if (rule.field === "all" || !ruleIsComplete(rule)) return null;
  const v = rule.value.trim();
  switch (rule.field) {
    case "year":
      if (rule.operator === "between") return `released between ${v} and ${rule.value2}`;
      if (rule.operator === "before") return `released before ${v}`;
      if (rule.operator === "after") return `released after ${v}`;
      return `released in ${v}`;
    case "genre": {
      const genres = v.split(MULTI_SEP).filter(Boolean);
      if (rule.operator === "is_not") return `not tagged ${v}`;
      return `tagged ${listWords(genres, "or")}`;
    }
    case "artist":
      return rule.operator === "contains" ? `by an artist matching “${v}”` : `by ${v}`;
    case "type": {
      const plural = TYPE_PLURALS[v] ?? v;
      return rule.operator === "is_not" ? `that aren't ${plural}` : `that are ${plural}`;
    }
    case "explicit":
      return rule.operator === "yes" ? "with explicit tracks" : "with no explicit tracks";
    case "list":
      return v === "favorite" ? "on your favorites list" : "on your recommendations list";
    case "plays": {
      const n = Number(v);
      const times = n === 1 ? "once" : n === 2 ? "twice" : `${v} times`;
      if (rule.operator === "gte") return `played at least ${times}`;
      if (rule.operator === "lte") return n === 0 ? "never played" : `played at most ${times}`;
      return n === 0 ? "never played" : `played exactly ${times}`;
    }
    case "last_played":
      if (rule.operator === "never") return "never played";
      if (rule.operator === "within_days") return `played in the last ${describeDays(v)}`;
      return `not played in the last ${describeDays(v)}`;
    case "saved":
      if (rule.operator === "within_days") return `saved in the last ${describeDays(v)}`;
      return `saved more than ${describeDays(v)} ago`;
    default:
      return null;
  }
}

/**
 * What a crate's filters let in, as one sentence: "Favorites saved more than
 * a year ago and not played in the last 6 months." Null when the filters let
 * nothing in (no complete rules), i.e. the crate is hand-picked only.
 */
export function describeFilters(
  filters: { rules: FilterRule[]; matchMode: "AND" | "OR" },
  includeRecommendations: boolean
): string | null {
  const complete = filters.rules.filter(ruleIsComplete);
  if (complete.length === 0) return null;
  const noun = includeRecommendations ? "Favorites and recommendations" : "Favorites";
  const everything = complete.some((r) => r.field === "all");
  if (everything && (filters.matchMode === "OR" || complete.length === 1)) {
    return includeRecommendations ? "Everything in your library." : "Every favorite in your library.";
  }
  const phrases = complete.map(describeRule).filter((p): p is string => p !== null);
  return `${noun} ${listWords(phrases, filters.matchMode === "OR" ? "or" : "and")}.`;
}
