import { useEffect, useMemo } from "react";
import { getPresenceAtLocation } from "@/lib/travelPresenceResolver";
import { isUserPresenceEntity } from "@/lib/sceneStripConfig";
import { isCharacterInSceneSpace } from "@/lib/sceneSpacePresence";

/**
 * useSceneSpacePresence — who is physically inside the space this scene occupies, and the
 * automatic preselection that follows from it.
 *
 * Presence is read from the app's existing authority (the travel presence resolver). The
 * space is the existing space key the visit already carries: a residential unit, a business,
 * or a communal space inside the property. This adds no presence system and moves nobody.
 */
export function useSceneSpacePresence({
  location,
  locationId,
  activeUnitId,
  characters = [],
  unifiedPresenceEntities = [],
  currentUser = null,
  regularNpcIds = new Set(),
  characterIds = [],
  isResidentialSpace = false,
  privateSpaceOccupantIds = new Set(),
  setSelectedNpcIds = () => {},
  unitAutoSelectedIdsRef,
  unitManualDeselectRef,
  previousUnitIdRef,
  // FOLLOW. The people the user chose to bring along are kept selected through every space
  // change. This only ADDS them — the space's own automatic selection still runs exactly as
  // before, and nothing is ever removed because of it.
  alwaysSelectedIds = [],
}) {
  const presenceById = useMemo(
    () => new Map((unifiedPresenceEntities || []).filter((e) => e?.id).map((e) => [e.id, e])),
    [unifiedPresenceEntities]
  );

  // The people genuinely present, minus the user, placeholders, and whoever the user
  // already brought along (they are selected through the visit itself).
  const candidates = useMemo(() => {
    if (!location?.id) return [];
    return getPresenceAtLocation(location, unifiedPresenceEntities).filter((e) => e?.id
      && !isUserPresenceEntity(e, currentUser?.id)
      && !String(e.id).startsWith("npc_")
      // A Regular NPC who is here is listed in Who's Here; they are never auto-selected.
      && !regularNpcIds.has(e.id)
      && !characterIds.includes(e.id));
  }, [location?.id, unifiedPresenceEntities, currentUser?.id, regularNpcIds, characterIds.join(',')]);

  const presentHereIds = useMemo(() => {
    if (!location?.id) return [];
    // ONE SPACE — an apartment, a hotel room, a business, a communal space. Only the people
    // actually inside THAT space are here. Living in the property, working in another
    // business, or visiting another part of the World is not being in this room.
    if (activeUnitId) {
      return candidates
        .filter((e) => isCharacterInSceneSpace({
          location,
          spaceId: activeUnitId,
          person: characters.find((c) => c.id === e.id) || e,
          presenceById,
        }))
        .map((e) => e.id);
    }
    // WHOLE PROPERTY — whoever is genuinely here, never someone inside a private space of
    // it. In a residence, someone working or at school inside this same property is at that
    // workplace or school, not here.
    return candidates
      .filter((e) => !privateSpaceOccupantIds.has(e.id))
      .filter((e) => !(isResidentialSpace && (e.resolved_presence_status === "at_work" || e.resolved_presence_status === "at_school")))
      .map((e) => e.id);
  }, [location?.id, activeUnitId, isResidentialSpace, candidates, privateSpaceOccupantIds, presenceById, characters.length]);

  // Presence decides who is AVAILABLE and initially selected; the selection itself decides
  // who actually participates. Entering a location or one of its spaces preselects the
  // people actually there. Someone the user deselects is never re-selected for that space,
  // and moving to another space starts a fresh automatic selection for it.
  useEffect(() => {
    if (!location?.id || !previousUnitIdRef || !unitManualDeselectRef || !unitAutoSelectedIdsRef) return;
    if (previousUnitIdRef.current !== activeUnitId) {
      previousUnitIdRef.current = activeUnitId;
      unitManualDeselectRef.current = new Set();
    }
    // Followed people are part of what is selected here. They are only added: the space's own
    // automatic selection below is unchanged, and no one is removed on their account.
    const followed = (alwaysSelectedIds || []).filter(Boolean);
    const nextAuto = [...new Set([...presentHereIds, ...followed])]
      .filter((id) => !unitManualDeselectRef.current.has(id) || followed.includes(id));
    const previousAuto = unitAutoSelectedIdsRef.current;
    unitAutoSelectedIdsRef.current = nextAuto;
    setSelectedNpcIds((prev) => {
      const current = prev || [];
      const base = current.filter((id) => !previousAuto.includes(id) || nextAuto.includes(id));
      const merged = [...new Set([...base, ...nextAuto])];
      if (merged.length === current.length && merged.every((id) => current.includes(id))) return prev;
      return merged;
    });
  }, [activeUnitId, location?.id, presentHereIds.join(','), (alwaysSelectedIds || []).join(',')]);

  return { presenceById, presentHereIds };
}