/**
 * useScenePresenceAcknowledgment
 *
 * An open Scenes page must reflect the life actually happening in Pocketfriend. When an
 * existing authoritative system commits a change for someone in the scene — they fall
 * asleep, wake, leave for work or school, or go somewhere else — the scene says so at once,
 * without the user exiting, refreshing or reopening the page.
 *
 * This is NOT a presence authority and NOT polling. It reads the committed Character record
 * the rest of the app already writes, through the existing live subscription, and it never
 * decides where anyone is. It only reports what was committed.
 *
 * The narrative describes the actual committed change: someone who is already physically at
 * the workplace when their shift begins is said to start work, never to have just left for
 * work. Ordinary sleep is described as sleep, never as passing out.
 *
 * Unchanged presence, repeated refreshes and unrelated record updates produce no narrative,
 * because each character's committed presence is compared with what was last acknowledged.
 */

import { useEffect, useRef } from "react";
import { base44 } from "@/api/base44Client";
import { invalidateSceneCharacters } from "@/lib/sceneCharacterQueries";

const SLEEP_STATES = new Set(["sleeping", "napping"]);

const presenceKey = (rec) => `${rec?.resolved_presence_status || ""}|${rec?.resolved_current_location_id || ""}`;

export function useScenePresenceAcknowledgment({
  locationId,
  locationName,
  participants = [],
  setMessages,
  queryClient,
}) {
  // Who is in the scene right now. A person who has left is no longer a participant, so
  // nothing further about them is narrated into this scene.
  const cast = (participants || []).filter((p) => p?.id && !p.isNpc && !p.isUser);
  const castIdsRef = useRef([]);
  castIdsRef.current = cast.map((p) => p.id);

  // What has already been said for each person, so a repeated record update or a refresh
  // never repeats a narrative that was already given.
  const seenRef = useRef({});
  const seededRef = useRef(new Set());

  // The state each person was in when the scene opened is the starting point — opening the
  // page is not a transition, so nobody is announced as having just fallen asleep.
  cast.forEach((p) => {
    if (seededRef.current.has(p.id)) return;
    seededRef.current.add(p.id);
    seenRef.current[p.id] = { key: presenceKey(p), status: p.resolved_presence_status || "" };
  });

  useEffect(() => {
    if (!locationId || typeof base44.entities.Character?.subscribe !== "function") return;

    const unsubscribe = base44.entities.Character.subscribe((event) => {
      // The subscription reports { id, type, data }; older clients hand over the record.
      const rec = event?.data || event;
      if (!rec?.id || !castIdsRef.current.includes(rec.id)) return;

      const key = presenceKey(rec);
      const previous = seenRef.current[rec.id];
      if (previous?.key === key) return; // unchanged presence — nothing to say
      seenRef.current[rec.id] = { key, status: rec.resolved_presence_status || "" };

      const name = rec.name || rec.display_name || "Someone";
      const status = rec.resolved_presence_status || "";
      const place = rec.resolved_current_location_name || null;
      const here = rec.resolved_current_location_id === locationId;
      const wasAsleep = SLEEP_STATES.has(previous?.status || "");

      let line = null;
      if (SLEEP_STATES.has(status)) {
        line = status === "napping" ? `${name} lies down for a nap.` : `${name} has gone to sleep.`;
      } else if (wasAsleep) {
        line = `${name} wakes up.`;
      } else if (status === "at_work") {
        // Already here when the shift begins: they start work, they do not travel to it.
        line = here
          ? `${name} starts work at ${place || locationName}.`
          : `${name} leaves for work${place ? ` at ${place}` : ""}.`;
      } else if (status === "at_school") {
        line = here ? `${name} is at ${place || "school"}.` : `${name} heads off to ${place || "school"}.`;
      } else if (!here) {
        // The observable departure only. Where they went is not disclosed here: the note
        // reports that they left, and grants no knowledge the user has not acquired.
        line = `${name} has left ${locationName || "the location"}.`;
      }

      // Who's Here and the scene's participation follow the committed presence either way,
      // so a departed person stops being listed, stops witnessing, and gains no memory of
      // anything that happens after they left.
      // Every character source the page reads is refreshed together, so an open scene stops
      // showing someone at a place they have already left.
      invalidateSceneCharacters(queryClient);

      if (!line) return;
      setMessages?.((prev) => [...prev, {
        id: `presence_${rec.id}_${Date.now()}`,
        sender: "narrative",
        content: line,
        timestamp: new Date().toISOString(),
      }]);
    });

    return () => { if (typeof unsubscribe === "function") unsubscribe(); };
  }, [locationId, locationName]);
}