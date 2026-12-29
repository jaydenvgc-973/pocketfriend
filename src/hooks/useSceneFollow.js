import { useCallback, useEffect, useRef, useState } from "react";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";

/**
 * useSceneFollow — FOLLOW (replaces Stay With Me).
 *
 * Follow is an individual character toggle on the existing Scenes page. It gives continuity
 * INSIDE the location the user is in — its rooms, spaces and zones — and it never restricts the
 * character's own life.
 *
 * WHAT IT DOES
 *   • when the user directs a move into another space of this place, the followed character
 *     steps there too, through the narrow internal-space writer (moveCharacterWithinSpace),
 *     which records only the space they are standing in. Pending scheduled relocations, future
 *     obligations, commitments, travel information and presence classification are untouched;
 *   • while Watching, the same navigation moves the followed character without making the user
 *     physically present;
 *   • when a followed character moves on their own while being observed, the observer's VIEW
 *     moves to where they actually are — no second physical movement is initiated.
 *
 * WHAT IT NEVER DOES
 *   • it never prevents, delays or reverses a character's own departure. A person who is not
 *     here, or who is on their way somewhere, is left alone: they are never pulled back because
 *     the user navigated elsewhere;
 *   • it never changes automatic selection, eligibility or movement permissions;
 *   • selecting someone for conversation never enables Follow.
 *
 * The choice itself is Follow's own state. It survives the transition to another scene, so a
 * followed character stays followed until the user toggles it off.
 */
const STORAGE_KEY = "scenefollow_ids";

function readStoredFollowIds() {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
  } catch (_) {
    return [];
  }
}

export function useSceneFollow({ locationId = null, characters = [] } = {}) {
  const { toast } = useToast();
  const [followIds, setFollowIds] = useState(readStoredFollowIds);
  // The latest choice, readable from handlers without waiting for a re-render.
  const followRef = useRef([]);
  followRef.current = followIds;
  // The records the scene already holds, so a departure is respected without asking again.
  const presenceRef = useRef(new Map());
  presenceRef.current = new Map((characters || []).map((c) => [c.id, c]));

  useEffect(() => {
    try {
      if (followIds.length > 0) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(followIds));
      else sessionStorage.removeItem(STORAGE_KEY);
    } catch (_) { /* storage being unavailable never changes what Follow does */ }
  }, [followIds.join(",")]);

  const isFollowing = useCallback((id) => followIds.includes(id), [followIds]);

  const toggleFollow = useCallback((id) => {
    if (!id) return;
    setFollowIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  /**
   * The followed people step into the space the user chose, inside this same place.
   *
   * Only someone who is actually here is brought along: a person whose committed presence is
   * elsewhere, or who is travelling, keeps their own departure and is left untouched. The
   * movement itself is reported by its own outcome — only people who actually moved are
   * returned, so selection never claims someone accompanied when they did not.
   */
  const moveFollowedToSpace = useCallback(async (spaceId) => {
    const ids = followRef.current.filter(Boolean);
    if (!locationId || ids.length === 0) return [];
    const moved = [];
    let failed = 0;
    for (const id of ids) {
      const record = presenceRef.current.get(id) || null;
      const committed = record?.resolved_current_location_id || null;
      const traveling = !!record?.travel_status && record.travel_status !== "not_traveling";
      // They have gone somewhere else on their own. Following does not undo that.
      if (record && ((committed && committed !== locationId) || traveling)) continue;
      try {
        const res = await base44.functions.invoke("moveCharacterWithinSpace", {
          characterId: id,
          locationId,
          spaceId: spaceId || null,
        });
        const data = res?.data || {};
        if (data.moved === true) moved.push(id);
        else if (data.reason !== "not_present") failed += 1;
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

/**
 * The natural way to say where someone has gone, from the departure the records actually show —
 * never the app's own vocabulary.
 */
function departureLabel(record, destinationName) {
  const travel = String(record?.travel_status || "");
  const status = String(record?.resolved_presence_status || "");
  if (travel === "traveling_to_work" || status === "at_work") return "is heading to work";
  if (travel === "traveling_to_school" || status === "at_school") return "is heading to school";
  if (status === "hospitalized") return `is being taken to ${destinationName || "the hospital"}`;
  if (status === "incarcerated") return `is being taken to ${destinationName || "a facility"}`;
  if (destinationName) return `is heading to ${destinationName}`;
  return "is heading somewhere else";
}

/**
 * useFollowedDeparture — a followed character has gone somewhere on their own.
 *
 * Their own work, school, appointments, scheduled travel and autonomous movement keep running
 * exactly as before; this only reads the result. The departure is never waited on: it has
 * already happened by the time the user is asked whether they want to continue following.
 *
 * Whether the destination can be reached is decided by the same destination set the app already
 * offers this account, never by a new rule.
 */
export function useFollowedDeparture({ location, followIds = [], characters = [], locations = [] }) {
  const [departure, setDeparture] = useState(null);
  const announcedRef = useRef(new Map());
  // A departure is a character leaving the scene the user is in. Someone who was already
  // somewhere else when the scene opened has not departed from here, and is not announced.
  const seenHereRef = useRef(new Set());
  const locationId = location?.id || null;
  const reachable = useRef(new Set());
  reachable.current = new Set((locations || []).map((l) => l.id).filter(Boolean));

  const consider = useCallback((records) => {
    if (!locationId) return;
    const byId = new Map((records || []).map((r) => [r.id, r]));
    (followIds || []).forEach((id) => {
      const record = byId.get(id);
      if (!record) return;
      const committed = record.resolved_current_location_id || null;
      const traveling = !!record.travel_status && record.travel_status !== "not_traveling";
      // No committed presence recorded: nothing is claimed about where they are.
      if (!committed) return;
      // They are still here, so a previous departure has ended and may be announced again later.
      if (committed === locationId && !traveling) {
        seenHereRef.current.add(id);
        announcedRef.current.delete(id);
        return;
      }
      const destinationId = record.travel_destination_location_id || record.traveling_to_location_id || committed;
      const destinationName = record.travel_destination_location_name || record.traveling_to_location_name || record.resolved_current_location_name || null;
      const key = `${destinationId || ""}:${traveling ? "traveling" : "arrived"}`;
      if (announcedRef.current.get(id) === key) return;
      announcedRef.current.set(id, key);
      // They were never here in this scene, so there is nothing to continue from.
      if (!seenHereRef.current.has(id)) return;
      setDeparture({
        id,
        name: record.name || "They",
        destinationId,
        destinationName,
        accessible: !!(destinationId && reachable.current.has(destinationId)),
        label: departureLabel(record, destinationName),
      });
    });
  }, [locationId, followIds.join(",")]);

  // What the scene already holds.
  useEffect(() => {
    consider(characters);
  }, [consider, (characters || []).map((c) => `${c.id}:${c.resolved_current_location_id || ""}:${c.travel_status || ""}:${c.travel_destination_location_id || ""}`).join("|")]);

  // And what changes while the scene is open — a departure reaches the page as it happens.
  useEffect(() => {
    if (!locationId || followIds.length === 0) return;
    const unsubscribe = base44.entities.Character.subscribe((event) => {
      const record = event?.data;
      if (!record?.id || !followIds.includes(record.id)) return;
      consider([record]);
    });
    return unsubscribe;
  }, [locationId, followIds.join(","), consider]);

  const dismiss = useCallback(() => setDeparture(null), []);
  return { departure, dismiss };
}