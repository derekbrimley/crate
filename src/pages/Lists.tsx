import React, { useState, useEffect, useMemo } from "react";
import { Layout } from "../components/Layout";
import { LibraryShelf } from "../components/library/LibraryShelf";
import { ProfileDropdown } from "../components/library/ProfileDropdown";
import { VinylDisc } from "../components/VinylDisc";
import { useDataCache } from "../contexts/DataCache";
import type { Item, CrateDefinition } from "../types";
import AdvancedFilters from "../components/library/AdvancedFilters";
import DuplicatesPanel from "../components/library/DuplicatesPanel";
import CoveragePanel from "../components/library/CoveragePanel";
import { findUncovered } from "../lib/coverage";
import { applyFilters, getItemGenres, isMissingMetadata, ruleIsComplete, type FilterRule } from "../lib/filters";
import { everythingRule } from "../../lib/crates";
import { backfillMetadata } from "../services/api";
import { CrateEditorModal, makeEmptyCrate } from "../components/CrateEditorModal";
import { ProfileButton } from "../components/PageHeader";

const SPINES_PER_ROW = 14;

type SortKey = "title" | "artist" | "plays" | "recent" | "added";
type GroupKey = "none" | "artist" | "genre";
type ListFilter = "all" | "favorite" | "recommendation";

const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: "title", label: "TITLE" },
  { key: "artist", label: "ARTIST" },
  { key: "plays", label: "PLAYS" },
  { key: "recent", label: "RECENT" },
  { key: "added", label: "ADDED" },
];

const GROUP_OPTIONS: { key: GroupKey; label: string }[] = [
  { key: "none", label: "NONE" },
  { key: "artist", label: "ARTIST" },
  { key: "genre", label: "GENRE" },
];

/**
 * A new crate that reproduces the Library's current view. The quick list
 * filter maps onto the crate's recommendations toggle; showing recommendations
 * only can't be expressed, so that view becomes favorites + recommendations.
 */
function crateFromLibraryView(
  position: number,
  rules: FilterRule[],
  matchMode: "AND" | "OR",
  listFilter: ListFilter
): CrateDefinition {
  const favoritesOnly =
    listFilter === "favorite" || rules.some((r) => r.field === "list" && r.value === "favorite");
  const kept = rules.filter((r) => r.field !== "list" && ruleIsComplete(r));
  return {
    ...makeEmptyCrate(position),
    // An unfiltered view is the whole library, which a crate spells "Everything".
    filters: { rules: kept.length > 0 ? kept : [everythingRule()], matchMode },
    include_recommendations: !favoritesOnly,
  };
}

const SECTION_LABEL: React.CSSProperties = { fontSize: 12, letterSpacing: "0.15em", color: "rgb(var(--c-muted))" };

/** Sort / list / group controls: touch-sized chips. */
const CHIP: React.CSSProperties = { fontSize: 13, padding: "8px 12px", minHeight: 40 };

interface ListsProps {
  onLogout: () => void;
}

export function Lists({ onLogout }: ListsProps) {
  const {
    favorites, setFavorites,
    recommendations, setRecommendations,
    listsLoaded, loadLists,
    pickStats,
    crateDefs, saveCrateDefs, crateMetaLoaded, loadCrateMeta,
  } = useDataCache();

  const [loading, setLoading] = useState(!listsLoaded);
  const [sort, setSort] = useState<SortKey>("artist");
  const [sortDir, setSortDir] = useState<1 | -1>(1);
  const [group, setGroup] = useState<GroupKey>("none");
  const [search, setSearch] = useState("");
  const [listFilter, setListFilter] = useState<ListFilter>("all");
  const [selectedAlbumId, setSelectedAlbumId] = useState<number | null>(null);
  const [showProfile, setShowProfile] = useState(false);
  const [rules, setRules] = useState<FilterRule[]>([]);
  const [matchMode, setMatchMode] = useState<"AND" | "OR">("AND");
  const [showDuplicates, setShowDuplicates] = useState(false);
  const [showCoverage, setShowCoverage] = useState(false);
  const [showControls, setShowControls] = useState(false);
  const [showTools, setShowTools] = useState(false);
  const [editing, setEditing] = useState<CrateDefinition | null>(null);

  // Crate definitions feed the coverage panel and "save as crate".
  useEffect(() => {
    if (!crateMetaLoaded) loadCrateMeta();
  }, [crateMetaLoaded, loadCrateMeta]);

  useEffect(() => {
    if (!listsLoaded) {
      setLoading(true);
      loadLists().finally(() => setLoading(false));
    }
  }, [listsLoaded, loadLists]);

  useEffect(() => {
    if (!listsLoaded) return;
    const hasMissing = [...favorites, ...recommendations].some(isMissingMetadata);
    if (!hasMissing) return;
    // Gate: run at most once per browser session
    try {
      if (typeof sessionStorage !== "undefined" && sessionStorage.getItem("crate_backfill_done")) {
        return;
      }
    } catch {}
    let cancelled = false;
    try {
      if (typeof sessionStorage !== "undefined") {
        sessionStorage.setItem("crate_backfill_done", "1");
      }
    } catch {}
    backfillMetadata()
      .then((r) => {
        if (!cancelled && r.updated > 0) loadLists();
      })
      .catch(() => {});
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listsLoaded]);

  const allItems = useMemo(() => {
    if (listFilter === "favorite") return favorites;
    if (listFilter === "recommendation") return recommendations;
    return [...favorites, ...recommendations];
  }, [favorites, recommendations, listFilter]);

  const allLibraryItems = useMemo(
    () => [...favorites, ...recommendations],
    [favorites, recommendations]
  );

  const availableGenres = useMemo(() => {
    const set = new Set<string>();
    for (const item of allItems) for (const g of getItemGenres(item)) set.add(g);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allItems]);

  const uncovered = useMemo(
    () => findUncovered(allLibraryItems, crateDefs, pickStats),
    [allLibraryItems, crateDefs, pickStats]
  );

  const filtered = useMemo(() => {
    if (!search) return allItems;
    const q = search.toLowerCase();
    return allItems.filter(
      (a) => a.title.toLowerCase().includes(q) || a.creator.toLowerCase().includes(q)
    );
  }, [allItems, search]);

  // How many sort & filter settings differ from the defaults, for the button's badge.
  const activeControls =
    (listFilter !== "all" ? 1 : 0) + (group !== "none" ? 1 : 0) + rules.filter(ruleIsComplete).length;

  const ruleFiltered = useMemo(
    () => applyFilters(filtered, rules, matchMode, pickStats),
    [filtered, rules, matchMode, pickStats]
  );

  const sorted = useMemo(() => {
    return [...ruleFiltered].sort((a, b) => {
      let v = 0;
      if (sort === "title") v = a.title.localeCompare(b.title);
      if (sort === "artist") v = a.creator.localeCompare(b.creator) || a.title.localeCompare(b.title);
      if (sort === "plays") {
        v = (pickStats.get(b.id)?.pickCount ?? 0) - (pickStats.get(a.id)?.pickCount ?? 0);
      }
      if (sort === "recent") {
        v = (pickStats.get(b.id)?.lastPickedTs ?? 0) - (pickStats.get(a.id)?.lastPickedTs ?? 0);
      }
      if (sort === "added") v = (b.added_at ?? 0) - (a.added_at ?? 0);
      return v * sortDir;
    });
  }, [ruleFiltered, sort, sortDir, pickStats]);

  function getGroupKey(item: Item): string {
    if (group === "artist") return item.creator;
    if (group === "genre") {
      try {
        const meta = typeof item.metadata === "string" ? JSON.parse(item.metadata) : item.metadata;
        const genres = meta?.genres as string[] | undefined;
        if (genres && genres.length > 0) return genres[0];
      } catch {}
      return "Unknown";
    }
    return "All";
  }

  const grouped = useMemo(() => {
    const map: Record<string, Item[]> = {};
    for (const item of sorted) {
      const key = getGroupKey(item);
      if (!map[key]) map[key] = [];
      map[key].push(item);
    }
    return Object.entries(map)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, albums]) => ({ key, albums }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sorted, group]);

  function handleSort(key: SortKey) {
    if (sort === key) setSortDir((d) => (d === 1 ? -1 : 1));
    else {
      setSort(key);
      setSortDir(1);
    }
  }

  const handleRemove = (item: Item) => {
    setFavorites((prev) => prev.filter((i) => i.id !== item.id));
    setRecommendations((prev) => prev.filter((i) => i.id !== item.id));
    setSelectedAlbumId(null);
  };

  const handlePromote = (item: Item) => {
    setRecommendations((prev) => prev.filter((i) => i.id !== item.id));
    setFavorites((prev) => [...prev, { ...item, list_type: "favorite" as const }]);
  };

  const handleDuplicatesDeleted = (ids: number[]) => {
    const idSet = new Set(ids);
    setFavorites((prev) => prev.filter((i) => !idSet.has(i.id)));
    setRecommendations((prev) => prev.filter((i) => !idSet.has(i.id)));
  };

  return (
    <Layout>
      {/* Custom header */}
      <div
        className="sticky top-0 z-40 relative"
        style={{
          background: "rgb(var(--c-surface) / calc(0.97 * var(--tint)))",
          backdropFilter: "blur(12px)",
          borderBottom: "1px solid rgb(var(--c-border))",
          paddingTop: "var(--safe-t)",
        }}
      >
        <div className="max-w-xl md:max-w-3xl lg:max-w-6xl mx-auto" style={{ padding: "10px 12px 9px" }}>
          {/* Title row */}
          <div className="flex items-center mb-2">
            <h1
              className="font-display flex-1 leading-none"
              style={{ fontSize: 22, color: "rgb(var(--c-text))", letterSpacing: "0.4em" }}
            >
              LIBRARY
            </h1>
            <div className="flex items-center gap-2">
              <ProfileButton open={showProfile} onClick={() => setShowProfile((v) => !v)} />
            </div>
          </div>

          {/* One row: filter the library, open sort & filter, or the ⋯ tools. */}
          <div className="flex items-center gap-2">
            <div
              className="flex-1 min-w-0 flex items-center gap-2"
              style={{
                border: "1px solid rgb(var(--c-border))",
                padding: "0 4px 0 12px",
                minHeight: 48,
                background: "rgb(var(--c-elevated))",
              }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0" style={{ color: "rgb(var(--c-muted))" }}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
              {/* 16px text: iOS zooms the page when focusing anything smaller. */}
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search Library"
                aria-label="Search Library"
                className="flex-1 min-w-0 bg-transparent border-none outline-none font-mono text-crate-text"
                style={{ fontSize: 16, padding: "10px 0" }}
              />
              {search && (
                <button
                  onClick={() => setSearch("")}
                  className="flex items-center justify-center bg-transparent border-none cursor-pointer shrink-0"
                  style={{ color: "rgb(var(--c-muted))", fontSize: 16, width: 40, height: 40 }}
                  aria-label="Clear search"
                >
                  ✕
                </button>
              )}
            </div>
            <button
              onClick={() => setShowControls(true)}
              className="font-mono shrink-0 cursor-pointer flex items-center gap-1.5"
              style={{
                minHeight: 48,
                padding: "0 12px",
                fontSize: 13,
                letterSpacing: "0.08em",
                border: activeControls > 0 ? "1px solid rgb(var(--c-accent))" : "1px solid rgb(var(--c-border))",
                color: activeControls > 0 ? "rgb(var(--c-accent))" : "rgb(var(--c-muted))",
                background: activeControls > 0 ? "rgb(var(--c-accent) / calc(0.1 * var(--tint)))" : "transparent",
              }}
              aria-label={`Sort and filter${activeControls > 0 ? `, ${activeControls} on` : ""}`}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                <path strokeLinecap="round" d="M4 6h16M7 12h10M10 18h4" />
              </svg>
              <span className="hidden sm:inline">SORT &amp; FILTER</span>
              {activeControls > 0 && <span>{activeControls}</span>}
            </button>
            <div className="relative shrink-0">
              <button
                onClick={() => setShowTools((v) => !v)}
                aria-label="Library tools"
                aria-haspopup="menu"
                aria-expanded={showTools}
                className="font-mono cursor-pointer flex items-center justify-center"
                style={{ width: 48, height: 48, fontSize: 20, border: showDuplicates || showCoverage ? "1px solid rgb(var(--c-accent))" : "1px solid rgb(var(--c-border))", color: showDuplicates || showCoverage ? "rgb(var(--c-accent))" : "rgb(var(--c-muted))", background: "transparent" }}
              >
                ⋯
              </button>
              {showTools && (
                <>
                  <div className="fixed inset-0 z-[29]" onClick={() => setShowTools(false)} />
                  <div
                    role="menu"
                    className="absolute right-0 z-30 animate-panel-open"
                    style={{ top: "calc(100% + 4px)", width: 220, background: "rgb(var(--c-elevated))", border: "1px solid rgb(var(--c-border))", boxShadow: "0 8px 32px rgba(0,0,0,0.85)" }}
                  >
                    {[
                      { label: showDuplicates ? "✓ Duplicates" : "Duplicates", run: () => { setSelectedAlbumId(null); setShowCoverage(false); setShowDuplicates((v) => !v); } },
                      { label: showCoverage ? "✓ Gaps" : "Gaps", run: () => { setSelectedAlbumId(null); setShowDuplicates(false); setShowCoverage((v) => !v); } },
                      { label: "Save view as crate", run: () => setEditing(crateFromLibraryView(crateDefs.length, rules, matchMode, listFilter)) },
                    ].map(({ label, run }, i) => (
                      <button
                        key={label}
                        role="menuitem"
                        onClick={() => { setShowTools(false); run(); }}
                        className="w-full text-left font-mono cursor-pointer"
                        style={{ minHeight: 48, padding: "0 14px", fontSize: 13, letterSpacing: "0.08em", color: "rgb(var(--c-text))", background: "transparent", border: "none", borderTop: i > 0 ? "1px solid rgb(var(--c-border))" : "none" }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
          <div className="font-mono" style={{ fontSize: 13, color: "rgb(var(--c-muted))", letterSpacing: "0.08em", marginTop: 8 }}>
            {ruleFiltered.length} {ruleFiltered.length === 1 ? "RECORD" : "RECORDS"} · BY {SORT_OPTIONS.find((o) => o.key === sort)?.label.toUpperCase()} {sortDir === 1 ? "↑" : "↓"}
          </div>
        </div>
        {showProfile && <ProfileDropdown onClose={() => setShowProfile(false)} onLogout={onLogout} />}
      </div>

      {/* Shelf content */}
      <div style={{ paddingTop: 18, paddingBottom: 20 }}>
        {showCoverage ? (
          <CoveragePanel albums={uncovered.albums} genres={uncovered.genres} onClose={() => setShowCoverage(false)} />
        ) : showDuplicates ? (
          <DuplicatesPanel
            items={allLibraryItems}
            pickStats={pickStats}
            onDeleted={handleDuplicatesDeleted}
            onClose={() => setShowDuplicates(false)}
          />
        ) : loading ? (
          <div style={{ padding: "0 12px" }}>
            {[...Array(3)].map((_, i) => (
              <div key={i} style={{ marginBottom: 16 }}>
                <div className="animate-pulse" style={{ height: 7, margin: "0 12px", background: "rgb(var(--c-wood))" }} />
                <div className="animate-pulse" style={{ height: 138, margin: "0 12px", background: "rgb(var(--c-shelf))" }} />
                <div className="animate-pulse" style={{ height: 8, margin: "0 12px", background: "rgb(var(--c-wood-dark))" }} />
              </div>
            ))}
          </div>
        ) : grouped.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 gap-4">
            <VinylDisc size={56} />
            <p className="font-mono text-center" style={{ fontSize: 13, color: "rgb(var(--c-muted))" }}>
              {search ? "no albums match" : listFilter === "recommendation" ? "no recommendations yet" : listFilter === "favorite" ? "no favorites yet — add some records" : "no albums yet — add some records"}
            </p>
          </div>
        ) : (
          grouped.map(({ key, albums }) => (
            <LibraryShelf
              key={key}
              albums={albums}
              spinesPerRow={SPINES_PER_ROW}
              groupLabel={group !== "none" ? key : undefined}
              selectedAlbumId={selectedAlbumId}
              onSelectAlbum={setSelectedAlbumId}
              onRemoveAlbum={handleRemove}
              onPromoteAlbum={handlePromote}
              pickStats={pickStats}
              sortKey={sort}
            />
          ))
        )}
      </div>

      {showControls && (
        <>
          <div className="fixed inset-0 z-[80]" style={{ background: "rgba(0,0,0,0.6)" }} onClick={() => setShowControls(false)} />
          <div
            role="dialog"
            aria-label="Sort and filter"
            className="fixed inset-x-0 bottom-0 z-[81] max-w-lg mx-auto flex flex-col"
            style={{ background: "rgb(var(--c-modal))", borderTop: "2px solid rgb(var(--c-accent))", borderRadius: "12px 12px 0 0", maxHeight: "85dvh", paddingBottom: "var(--safe-b)" }}
          >
            <div className="flex items-center gap-2 shrink-0" style={{ padding: "12px 8px 10px 18px", borderBottom: "1px solid rgb(var(--c-border))" }}>
              <div className="flex-1 font-display" style={{ fontSize: 20, color: "rgb(var(--c-text))", letterSpacing: "0.14em" }}>SORT &amp; FILTER</div>
              <button
                onClick={() => setShowControls(false)}
                className="shrink-0 cursor-pointer font-mono"
                style={{ minWidth: 64, height: 44, background: "transparent", border: "none", color: "rgb(var(--c-accent))", fontSize: 15 }}
              >
                Done
              </button>
            </div>
            <div className="overflow-y-auto flex flex-col gap-4" style={{ padding: "14px 18px 18px" }}>
              <section>
                <div className="font-mono mb-2" style={SECTION_LABEL}>SORT</div>
                <div className="flex gap-2 flex-wrap">
                  {SORT_OPTIONS.map(({ key, label }) => (
                    <button
                      key={key}
                      onClick={() => handleSort(key)}
                      className="font-mono cursor-pointer"
                      style={{
                        ...CHIP,
                    letterSpacing: "0.08em",
                    border: sort === key ? "1px solid rgb(var(--c-accent))" : "1px solid rgb(var(--c-border))",
                    background: sort === key ? "rgb(var(--c-accent) / calc(0.1 * var(--tint)))" : "transparent",
                    color: sort === key ? "rgb(var(--c-accent))" : "rgb(var(--c-muted))",
                      }}
                    >
                      {label}{sort === key ? (sortDir === 1 ? " ↑" : " ↓") : ""}
                    </button>
                  ))}
                </div>
              </section>
              <section>
                <div className="font-mono mb-2" style={SECTION_LABEL}>LIST</div>
                <div className="flex gap-2 flex-wrap">
                  {([["all", "ALL"], ["favorite", "FAVORITES"], ["recommendation", "RECOMMENDATIONS"]] as [ListFilter, string][]).map(([key, label]) => (
                    <button
                      key={key}
                      onClick={() => { setListFilter(key); setSelectedAlbumId(null); }}
                      className="font-mono cursor-pointer"
                      style={{
                        ...CHIP,
                    letterSpacing: "0.08em",
                    border: listFilter === key ? "1px solid rgb(var(--c-accent))" : "1px solid rgb(var(--c-border))",
                    background: listFilter === key ? "rgb(var(--c-accent) / calc(0.1 * var(--tint)))" : "transparent",
                    color: listFilter === key ? "rgb(var(--c-accent))" : "rgb(var(--c-muted))",
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </section>
              <section>
                <div className="font-mono mb-2" style={SECTION_LABEL}>GROUP</div>
                <select
                  value={group}
                  onChange={(e) => { setGroup(e.target.value as GroupKey); setSelectedAlbumId(null); }}
                  className="font-mono cursor-pointer outline-none"
                  aria-label="Group by"
                  style={{
                    ...CHIP,
                    minWidth: 160,
                    border: group !== "none" ? "1px solid rgb(var(--c-accent))" : "1px solid rgb(var(--c-border))",
                    background: "rgb(var(--c-elevated))",
                    color: group !== "none" ? "rgb(var(--c-accent))" : "rgb(var(--c-text))",
                  }}
                >
                  {GROUP_OPTIONS.map((o) => (
                    <option key={o.key} value={o.key}>{o.label}</option>
                  ))}
                </select>
              </section>
              <section>
                <div className="font-mono mb-2" style={SECTION_LABEL}>FILTERS</div>
                <AdvancedFilters
                  alwaysOpen
                  rules={rules}
                  matchMode={matchMode}
                  availableGenres={availableGenres}
                  onChangeRules={(r) => { setRules(r); setSelectedAlbumId(null); }}
                  onChangeMatchMode={setMatchMode}
                  hiddenFields={["all"]}
                  size="large"
                />
              </section>
            </div>
          </div>
        </>
      )}
      {editing && (
        <CrateEditorModal
          initial={editing}
          onSave={async (crate) => {
            try {
              await saveCrateDefs([...crateDefs, crate]);
              setEditing(null);
            } catch (err) {
              console.error("Failed to save crate:", err);
            }
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </Layout>
  );
}
