import { useCallback, useEffect, useRef, useState } from "react";
import { base44 } from "@/api/base44Client";

/**
 * useSceneFollow — FOLLOW (replaces Stay With Me).
 *
 * Follow is a per-character choice made on the Scenes page: this person comes with me as I
 * move between rooms and spaces. It is not a second travel system — the person's real
 * presence is written by the app's authoritative movement writer
 * (updateCharacterLocation), exactly as every other scene movement is written, and their
 * selection is kept while they are followed.
 *
 * WHAT FOLLOW DOES NOT DO:
 *   • it does not change automatic selection — the destination's own automatic selection
 *     still runs, and Follow only ADDS the followed person to what is selected; it never
 *     removes anyone, suppresses anyone, or changes who a space selects;
 *   • it does not make selecting someone for conversation mean following them;
 *   • it does not bind anyone: toggling it off leaves the person wherever they now are, with
 *     their own autonomy, schedules and movement untouched.
 */
export function useSceneFollow({ locationId = null }) {
  const [followIds, setFollowIds] = useState([]);
  // The latest choice, readable from handlers without waiting for a re-render.
  const followRef = useRef([]);
  followRef.current = followIds;

  const isFollowing = useCallback((id) => followIds.includes(id), [followIds]);

  const toggleFollow = useCallback((id) => {
    if (!id || String(id).startsWith("npc_")) return;
    setFollowIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  /**
   * The followed people physically enter the space the user moved into. One write per person
   * through the existing movement writer, which owns every movement rule and restriction.
   */
  const moveFollowedToSpace = useCallback(async (spaceId) => {
    const ids = followRef.current.filter(Boolean);
    if (!locationId || ids.length === 0) return;
    await Promise.all(ids.map((id) => base44.functions.invoke("updateCharacterLocation", {
      characterId: id,
      locationId,
      presenceStatus: "visiting",
      locationType: "visit",
      sourceReason: "follow",
      spaceId: spaceId || null,
    }).catch(() => {})));
  }, [locationId]);

  return { followIds, followRef, isFollowing, toggleFollow, moveFollowedToSpace };
}

/**
 * useObservedFollowNavigation — WATCHING MODE's view follows the person being watched.
 *
 * When a followed character is in another space of this place, the scene shows where they
 * actually are. Nobody is moved and nobody is made present by this: watching stays watching.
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