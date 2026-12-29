import { useCallback, useEffect, useRef, useState } from "react";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";

/**
 * useSceneFollow — FOLLOW (replaces Stay With Me).
 *
 * Follow is an individual character toggle on the existing Scenes page. It gives movement and
 * selection continuity INSIDE the current location — its rooms, spaces and zones. It adds no
 * selection rule, no eligibility rule and no second travel system.
 *
 * WHEN ENABLED:
 *   • the followed character accompanies user-directed movement between applicable spaces,
 *     written by the app's existing movement writer (updateCharacterLocation), which owns every
 *     movement rule, restriction and presence classification;
 *   • while Watching, the same user-directed navigation moves the followed character without
 *     making the user physically present;
 *   • when a followed character moves on their own while being observed, the observer's VIEW
 *     moves to where they actually are — no second physical movement is initiated;
 *   • Follow stays enabled through these internal transitions until it is toggled off.
 *
 * WHEN DISABLED: the character is no longer required to accompany navigation and keeps their
 * existing autonomy. Selecting someone for conversation never enables Follow.
 *
 * Nothing here reads or changes automatic selection: the destination's own automatic selection
 * runs exactly as before, with its own eligibility rules, and manual deselection stays the
 * user's decision. Follow only keeps its own designated character selected.
 */
export function useSceneFollow({ locationId = null }) {
  const { toast } = useToast();
  const [followIds, setFollowIds] = useState([]);
  // The latest choice, readable from handlers without waiting for a re-render.
  const followRef = useRef([]);
  followRef.current = followIds;

  const isFollowing = useCallback((id) => followIds.includes(id), [followIds]);

  const toggleFollow = useCallback((id) => {
    if (!id) return;
    setFollowIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  /**
   * The followed people accompany a user-directed move into the space the user chose.
   *
   * The write goes through the existing movement writer with no presence classification of our
   * own: it decides the classification from the records it already owns. An outcome that is not
   * a move is reported, never accepted as one — only the people who actually moved are returned,
   * so Follow never claims someone accompanied when they did not.
   */
  const moveFollowedToSpace = useCallback(async (spaceId) => {
    const ids = followRef.current.filter(Boolean);
    if (!locationId || ids.length === 0) return [];
    const moved = [];
    let failed = 0;
    for (const id of ids) {
      try {
        const res = await base44.functions.invoke("updateCharacterLocation", {
          characterId: id,
          locationId,
          sourceReason: "follow",
          spaceId: spaceId || null,
        });
        const data = res?.data || {};
        if (data.error) failed += 1; else moved.push(id);
      } catch (_) {
        failed += 1;
      }
    }
    if (failed > 0) {
      toast({
        title: "That move did not go through",
        description: "The character's presence was not changed, so they were not brought along.",
        variant: "destructive",
      });
    }
    return moved;
  }, [locationId, toast]);

  return { followIds, followRef, isFollowing, toggleFollow, moveFollowedToSpace };
}

/**
 * useObservedFollowNavigation — WATCHING MODE's view follows the person being watched.
 *
 * When a followed character is in another applicable space of this place, the scene shows where
 * they actually are. This is the observer's view only: nobody is moved and nobody is made
 * present by it, and no movement is initiated.
 */
export function useObservedFollowNavigation({ enabled = false, locationId = null, followIds = [], candidates = [], activeUnitId = null, onSpaceChange = null }) {
  const lastNavigationRef = useRef(null);

  useEffect(() => {
    if (!enabled || !locationId || followIds.length === 0 || !onSpaceChange) return;
    const followed = (candidates || []).find((c) => followIds.includes(c.id)
      && c.presence_space_location_id === locationId
      && c.presence_space_id);
    const space = followed?.presence_space_id || null;
    if (!space || space === activeUnitId) return;
    const navigation = `${space}|${activeUnitId || ""}`;
    if (lastNavigationRef.current === navigation) return;
    lastNavigationRef.current = navigation;
    onSpaceChange(space);
  }, [enabled, locationId, followIds.join(","), activeUnitId, (candidates || []).map((c) => `${c.id}:${c.presence_space_id || ""}`).join(",")]);
}