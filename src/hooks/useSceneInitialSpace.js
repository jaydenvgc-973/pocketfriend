import { useEffect, useRef } from "react";
import { resolveOccupantSpace } from "@/lib/sceneEstablishedSpace";

/**
 * useSceneInitialSpace — WHERE A WATCHED SCENE OPENS.
 *
 * Observing a place is not arriving at it: the people are already where they are, and the
 * property's point of entry is not that place. This applies the space their own established
 * circumstances put them in (see sceneEstablishedSpace) once, before the first picture and
 * the first beat.
 *
 * A zone the visit already carries is honoured exactly as it is, and a participating scene
 * is untouched: the user's own room and the place's default behaviour are never overridden.
 */
export function useSceneInitialSpace({ observeMode, location, spaceId, requestedZone, occupants, activeZone, setActiveZone }) {
  const appliedRef = useRef(null);
  const occupantKey = (occupants || []).map((p) => p?.id).filter(Boolean).join(',');
  useEffect(() => {
    if (!observeMode || !location?.id) return;
    if (requestedZone) return;
    if (!occupantKey) return;
    const key = `${location.id}|${spaceId || ""}`;
    // Once per place: a room the user changes afterwards is theirs, never re-resolved.
    if (appliedRef.current === key) return;
    appliedRef.current = key;
    const established = resolveOccupantSpace({ location, spaceId: spaceId || null, occupants });
    if (established && established !== activeZone) setActiveZone(established);
  }, [observeMode, location?.id, spaceId, requestedZone, occupantKey, activeZone]);
}