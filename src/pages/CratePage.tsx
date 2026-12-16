import React, { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Layout } from "../components/Layout";
import { PageHeader } from "../components/PageHeader";
import { VinylDisc } from "../components/VinylDisc";
import { CoverGrid, GridHeading } from "../components/CoverGrid";
import { SuggestionsSection, SuggestionsRail } from "../components/SuggestionsSection";
import { ItemSheet } from "../components/ItemSheet";
import { CrateEditorModal } from "../components/CrateEditorModal";
import { SortMenu } from "../components/SortMenu";
import { useLibraryData } from "../hooks/useLibraryData";
import { useRankedPool } from "../hooks/useRankedPool";
import { cratePool, DEFAULT_WEIGHTING } from "../../lib/crates";
import { describeFilters } from "../lib/filters";
import type { CrateSort } from "../../lib/ranking";
import type { CrateDefinition, Item } from "../types";

interface CratePageProps {
  onLogout: () => void;
}

/**
 * One crate's whole contents in the crate's chosen sort (longest unplayed by
 * default): playable records, then the ones played too recently, faded. A
 * shuffled order holds for the session until reshuffled.
 */
export function CratePage({ onLogout }: CratePageProps) {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { crateDefs, saveCrateDefs, allItems, pickStats, ready, setRankOrder } = useLibraryData();
  const [selected, setSelected] = useState<Item | null>(null);
  const [editing, setEditing] = useState<CrateDefinition | null>(null);
  // The sort just picked, shown while it saves.
  const [pendingSort, setPendingSort] = useState<CrateSort | null>(null);

  const crate = crateDefs.find((c) => c.id === id) ?? null;
  const pool = useMemo(
    () => (ready && crate ? cratePool(crate, allItems, pickStats) : null),
    [ready, crate, allItems, pickStats]
  );
  const sort = pendingSort ?? crate?.sort ?? "unplayed";
  const { ranked, resting, reshuffle } = useRankedPool(`crate:${id}`, pool, DEFAULT_WEIGHTING, sort);

  const handleSort = async (next: CrateSort) => {
    if (!crate) return;
    setPendingSort(next);
    // Switching to shuffle should deal a fresh order, not one from earlier.
    if (next === "shuffle") setRankOrder(`crate:${crate.id}`, undefined);
    try {
      await saveCrateDefs(crateDefs.map((c) => (c.id === crate.id ? { ...c, sort: next } : c)));
    } catch (err) {
      console.error("Failed to save sort:", err);
    } finally {
      setPendingSort(null);
    }
  };

  const handleSave = async (next: CrateDefinition) => {
    // New filters deserve a fresh order, not the old one with additions tacked on.
    setRankOrder(`crate:${next.id}`, undefined);
    await saveCrateDefs(crateDefs.map((c) => (c.id === next.id ? next : c)));
    setEditing(null);
  };

  const handleDelete = async (crateId: string) => {
    await saveCrateDefs(crateDefs.filter((c) => c.id !== crateId));
    setEditing(null);
    navigate("/");
  };

  return (
    <Layout>
      <PageHeader
        title={crate?.name || "Crate"}
        backTo="/"
        onLogout={onLogout}
      />

      <div style={{ paddingBottom: 100 }}>
        {!ready ? (
          <div className="mt-16 flex justify-center">
            <div className="w-6 h-6 rounded-full border-2 border-crate-accent border-t-transparent animate-spin" />
          </div>
        ) : !crate ? (
          <p className="mt-16 text-center font-mono text-[13px] text-crate-muted" style={{ letterSpacing: "0.1em", padding: "0 20px" }}>
            THIS CRATE NO LONGER EXISTS
          </p>
        ) : ranked.length + resting.length === 0 ? (
          <>
            {/* Nothing of its own: no sort to offer, but it can still be edited. */}
            <CrateHeading count={undefined} onEdit={() => setEditing(crate)} />
            {crate.ai_suggestions ? (
              // e.g. Surprise Me: Claude's picks get the whole page.
              <SuggestionsSection target={crate.id} onSelect={setSelected} />
            ) : (
              <EmptyCrate crate={crate} />
            )}
          </>
        ) : (
          <div className="flex items-start">
            <div className="flex-1 min-w-0">
              <CrateHeading
                count={ranked.length > 0 ? ranked.length : resting.length}
                onEdit={() => setEditing(crate)}
                sort={
                  <SortMenu
                    variant="heading"
                    prefix={ranked.length > 0 ? "UP NEXT" : "RECENTLY PLAYED"}
                    value={sort}
                    onChange={handleSort}
                    onReshuffle={reshuffle}
                    disabled={!pool}
                  />
                }
              />
              {ranked.length > 0 && <CoverGrid items={ranked} onSelect={setSelected} featureFirst />}
              {ranked.length > 0 && resting.length > 0 && <GridHeading label="RECENTLY PLAYED" count={resting.length} />}
              {resting.length > 0 && <CoverGrid items={resting} onSelect={setSelected} dimmed featureFirst={ranked.length === 0} />}
            </div>
            {crate.ai_suggestions && <SuggestionsRail target={crate.id} onSelect={setSelected} />}
          </div>
        )}
      </div>

      {selected && crate && (
        <ItemSheet item={selected} playSource={crate.id} crate={crate} onClose={() => setSelected(null)} />
      )}

      {editing && (
        <CrateEditorModal
          initial={editing}
          onSave={handleSave}
          onDelete={handleDelete}
          onClose={() => setEditing(null)}
        />
      )}
    </Layout>
  );
}

/**
 * The heading over a crate's records: the sort (tap to change it), how many,
 * and Edit. With no records of its own there's nothing to sort, so it's just Edit.
 */
function CrateHeading({ sort, count, onEdit }: { sort?: React.ReactNode; count: number | undefined; onEdit: () => void }) {
  return (
    <div className="flex items-center gap-2" style={{ padding: "0 12px", margin: "10px 0 8px" }}>
      {sort ? (
        <>
          <div className="min-w-0 shrink">{sort}</div>
          <div className="flex-1 h-px" style={{ background: "rgb(var(--c-border))", minWidth: 12 }} />
        </>
      ) : (
        <div className="flex-1" />
      )}
      {count !== undefined && (
        <span className="font-mono shrink-0" style={{ fontSize: 13, color: "rgb(var(--c-muted))" }}>{count}</span>
      )}
      <button
        type="button"
        onClick={onEdit}
        className="shrink-0 flex items-center gap-1.5 font-mono cursor-pointer"
        style={{ minHeight: 44, padding: "0 12px", fontSize: 13, letterSpacing: "0.1em", color: "rgb(var(--c-muted))", background: "transparent", border: "1px solid rgb(var(--c-border))" }}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
        </svg>
        EDIT
      </button>
    </div>
  );
}

/** Why a crate is empty: its rules in plain words, or that it's hand-picked. */
function EmptyCrate({ crate }: { crate: CrateDefinition }) {
  const rules = describeFilters(crate.filters, crate.include_recommendations);
  return (
    <div className="mt-12 flex flex-col items-center gap-3 text-center" style={{ padding: "0 24px" }}>
      <VinylDisc size={56} />
      <p className="font-mono" style={{ fontSize: 15, color: "rgb(var(--c-text))", maxWidth: 420, lineHeight: 1.5 }}>
        {rules ? "Nothing matches this crate right now." : "Nothing in this crate yet."}
      </p>
      <p className="font-mono" style={{ fontSize: 13, color: "rgb(var(--c-muted))", maxWidth: 420, lineHeight: 1.6 }}>
        {rules
          ? <>It holds: {rules.charAt(0).toLowerCase() + rules.slice(1)}</>
          : <>It's hand-picked. Add records with "Add to crate" on any album, or edit it to add rules.</>}
      </p>
    </div>
  );
}
