import { useEffect, useRef } from "react";
import { commonSpaceZone, getSceneSpaceMoves, resolveOccupantSpace, viewedRoomIds } from "@/lib/sceneEstablishedSpace";
import { resolveZoneForSpace } from "@/lib/sceneSpaceZones";

/**
 * useSceneInitialSpace — WHERE A WATCHED SCENE OPENS, AND WHO IS ACTUALLY IN THAT ROOM.
 *
 * Observing a place is not arriving at it: the people are already where they are, and the
 * property's point of entry is not that place. This applies the space their own established
 * circumstances put them in (see sceneEstablishedSpace) once, before the first picture and
 * the first beat.
 *
 * It also answers the question a single room cannot: EVERY person is resolved on their own,
 * so the cast of the room being viewed is that room's occupants — never everyone who shares
 * the property. A room nobody is established in stays empty.
 *
 * A zone the visit already carries is honoured exactly as it is, and a participating scene
 * keeps the user's own selected room: only explicit movement established in that scene is
 * reflected there.
 *
 * Returns `roomIds`: the people who belong in the room on screen, or null when there is no
 * room information at all (nothing is filtered then — today's behaviour).
 */
export function useSceneInitialSpace({
  observeMode,
  location,
  spaceId = null,
  requestedZone,
  occupants,
  activeZone,
  setActiveZone,
  // People whose presence in the moment does not depend on a room: a caregiver on duty and
  // the children they are supervising are never separated from the scene by a room rule.
  alwaysIds = [],
}) {
  const appliedRef = useRef(null);
  const people = (occupants || []).filter((p) => p && p.id);
  const moves = getSceneSpaceMoves(location?.id, spaceId);
  const occupantKey = people.map((p) => `${p.id}:${p.resolved_presence_status || ""}:${p.current_activity || ""}`).join(",");

  useEffect(() => {
    if (!observeMode || !location?.id) return;
    if (requestedZone) return;
    if (!occupantKey) return;
    const key = `${location.id}|${spaceId || ""}`;
    // Once per place: a room the user changes afterwards is theirs, never re-resolved.
    if (appliedRef.current === key) return;
    appliedRef.current = key;
    // The people's own circumstances first; a place where nothing establishes a room opens
    // in its shared living space rather than at its point of entry.
    const established = resolveOccupantSpace({ location, spaceId, occupants: people, moves })
      || commonSpaceZone(location);
    // The space on screen keeps its own room: a hospital room is never opened in the
    // property's shared space just because nothing else establishes a zone for the people in it.
    const nextZone = resolveZoneForSpace(location, location.zones || [], spaceId, established);
    if (nextZone && nextZone !== activeZone) setActiveZone(nextZone);
  }, [observeMode, location?.id, spaceId, requestedZone, occupantKey, activeZone]);

  const roomIds = viewedRoomIds({
    location,
    spaceId,
    people,
    viewedZone: activeZone || commonSpaceZone(location),
    moves,
    alwaysIds,
    observeMode,
  });

  return { roomIds };
}