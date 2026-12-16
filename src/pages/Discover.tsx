import React, { useCallback, useEffect, useState } from "react";
import { Layout } from "../components/Layout";
import { PageHeader } from "../components/PageHeader";
import { SortMenu } from "../components/SortMenu";
import { useToast } from "../contexts/Toast";
import { VinylDisc } from "../components/VinylDisc";
import { CoverGrid, GridHeading } from "../components/CoverGrid";
import { SwitchTrack } from "../components/SwitchTrack";
import { SuggestionsSection } from "../components/SuggestionsSection";
import { ItemSheet } from "../components/ItemSheet";
import { useLibraryData } from "../hooks/useLibraryData";
import { useRankedPool } from "../hooks/useRankedPool";
import { DISCOVER_WEIGHTING, type CrateSort } from "../../lib/ranking";
import { getPendingRecommendations, actOnRecommendation } from "../services/api";
import type { FriendRecommendation, Item } from "../types";

interface DiscoverProps {
  onLogout: () => void;
}

/**
 * A friend's recommendation shaped as an Item for the grid and details pane.
 * The _friend_rec metadata makes the pane offer add / dismiss instead of the
 * library actions.
 */
function friendRecToItem(rec: FriendRecommendation): Item {
  return {
    id: rec.id,
    user_id: rec.recipient_id,
    media_type: "album",
    list_type: "recommendation",
    title: rec.title,
    creator: rec.creator,
    image_url: rec.image_url,
    external_id: rec.external_id,
    external_uri: rec.external_uri,
    external_url: rec.external_url,
    added_at: rec.sent_at,
    metadata: { _friend_rec: true, _rec_id: rec.id, _sender_name: rec.sender_display_name },
  };
}

/**
 * Recommendations in the chosen sort (longest unplayed by default; shuffle is
 * weighted hard toward what you haven't heard); friend recs on top.
 */
export function Discover({ onLogout }: DiscoverProps) {
  const {
    recommendations, ready, loadLists, discoverSuggestions, setDiscoverSuggestions,
    discoverSort, setDiscoverSort, setRankOrder,
  } = useLibraryData();
  const [selected, setSelected] = useState<{ item: Item; fromFriend: boolean } | null>(null);
  const [friendRecs, setFriendRecs] = useState<Item[]>([]);
  const toast = useToast();

  const loadFriendRecs = useCallback(() => {
    getPendingRecommendations(20)
      .then(({ recommendations: recs }) => setFriendRecs(recs.map(friendRecToItem)))
      .catch(() => {});
  }, []);

  useEffect(() => { loadFriendRecs(); }, [loadFriendRecs]);

  const { ranked, resting, reshuffle } = useRankedPool(
    "discover", ready ? recommendations : null, DISCOVER_WEIGHTING, discoverSort
  );

  const handleSort = (next: CrateSort) => {
    // Switching to shuffle should deal a fresh order, not one from earlier.
    if (next === "shuffle") setRankOrder("discover", undefined);
    void setDiscoverSort(next);
  };

  // Accepting files the album under favorites server-side, so the lists reload.
  const handleAccept = async (item: Item) => {
    try {
      await actOnRecommendation(item.id, "accept");
      setFriendRecs((prev) => prev.filter((i) => i.id !== item.id));
      setSelected(null);
      loadLists();
    } catch (err) {
      console.error("Failed to accept recommendation:", err);
      toast.error(`Couldn't add ${item.title}.`, () => void handleAccept(item));
    }
  };

  const handleDismiss = async (item: Item) => {
    try {
      await actOnRecommendation(item.id, "dismiss");
      setFriendRecs((prev) => prev.filter((i) => i.id !== item.id));
    } catch (err) {
      console.error("Failed to dismiss recommendation:", err);
      toast.error(`Couldn't dismiss ${item.title}.`, () => void handleDismiss(item));
    }
  };

  const senderCaption = (item: Item) => {
    const meta = item.metadata as Record<string, unknown> | null;
    const name = meta?._sender_name as string | null | undefined;
    return name ? `from ${name}` : "from a friend";
  };

  return (
    <Layout>
      <PageHeader
        title="Discover"
        onLogout={onLogout}
      />

      <div style={{ paddingBottom: 100 }}>
        <button
          type="button"
          role="switch"
          aria-checked={discoverSuggestions}
          onClick={() => void setDiscoverSuggestions(!discoverSuggestions)}
          className="w-full flex items-center gap-3 text-left cursor-pointer"
          style={{ background: "transparent", border: "none", borderBottom: "1px solid rgb(var(--c-border))", padding: "12px 12px", minHeight: 56 }}
        >
          <span className="flex-1 min-w-0">
            <span className="block font-mono" style={{ fontSize: 15, color: "rgb(var(--c-text))" }}>✦ Claude suggestions</span>
            <span className="block font-mono mt-0.5" style={{ fontSize: 13, color: "rgb(var(--c-muted))" }}>New albums picked to match your favorites</span>
          </span>
          <SwitchTrack on={discoverSuggestions} color="--c-rec" />
        </button>

        {friendRecs.length > 0 && (
          <>
            <GridHeading label="FROM FRIENDS" count={friendRecs.length} />
            <CoverGrid items={friendRecs} onSelect={(item) => setSelected({ item, fromFriend: true })} caption={senderCaption} />
          </>
        )}

        {discoverSuggestions && <SuggestionsSection target="discover" onSelect={(item) => setSelected({ item, fromFriend: false })} />}

        {!ready ? (
          <div className="mt-16 flex justify-center">
            <div className="w-6 h-6 rounded-full border-2 border-crate-accent border-t-transparent animate-spin" />
          </div>
        ) : ranked.length + resting.length === 0 ? (
          <div className="mt-16 flex flex-col items-center gap-3">
            <VinylDisc size={56} />
            <p className="font-mono text-[13px] text-crate-muted text-center" style={{ letterSpacing: "0.1em" }}>
              NO RECOMMENDATIONS YET — ADD SOME WITH + RECOMMENDATION
            </p>
          </div>
        ) : (
          <>
            {ranked.length > 0 && (
              <>
                <div className="flex items-center gap-2" style={{ padding: "0 12px", margin: "10px 0 8px" }}>
                  <div className="min-w-0 shrink">
                    <SortMenu variant="heading" value={discoverSort} onChange={handleSort} onReshuffle={reshuffle} disabled={!ready} />
                  </div>
                  <div className="flex-1 h-px" style={{ background: "rgb(var(--c-border))", minWidth: 12 }} />
                  <span className="font-mono shrink-0" style={{ fontSize: 13, color: "rgb(var(--c-muted))" }}>{ranked.length}</span>
                </div>
                <CoverGrid items={ranked} onSelect={(item) => setSelected({ item, fromFriend: false })} />
              </>
            )}
            {resting.length > 0 && (
              <>
                <GridHeading label="RECENTLY PLAYED" count={resting.length} />
                <CoverGrid items={resting} onSelect={(item) => setSelected({ item, fromFriend: false })} dimmed />
              </>
            )}
          </>
        )}
      </div>

      {selected && (
        selected.fromFriend ? (
          <ItemSheet
            item={selected.item}
            playSource="discover"
            onClose={() => setSelected(null)}
            onPromote={handleAccept}
            onRemove={handleDismiss}
            hideStats
          />
        ) : (
          <ItemSheet item={selected.item} playSource="discover" onClose={() => setSelected(null)} />
        )
      )}
    </Layout>
  );
}
