/**
 * useSceneLifeJournalCadence — the Life Journal is written while the scene is still going.
 *
 * The people in a scene are living it now, not when the page closes. Every few actual
 * messages the scene's own journal writer is called with everything since the last entry,
 * so the experience is recorded at the moment it happens and dated by the moment it
 * happened.
 *
 * Generated narratives are not messages anyone said: they never count toward the
 * threshold. They DO belong to the experience being recorded, and they are included in the
 * material the entry is written from.
 *
 * Nothing is duplicated. The writer is told where the last entry ended, so an experience
 * recorded while the scene was going is never written a second time when the scene ends:
 * the exit path records only what is still unrecorded.
 */

import { useEffect, useRef } from "react";
import { writeSceneLifeEvents } from "@/lib/sceneLifeJournal";

// Approximately every 5 to 10 actual messages.
const RECORD_EVERY = 6;

export default function useSceneLifeJournalCadence({
  participants = [],
  location,
  messages = [],
  presenceWindows = null,
  userDisplayName,
  ownerEmail,
  userPresent = true,
  enabled = true,
  roster = [],
}) {
  // What has already been written, for each person separately. One person's entry being
  // saved never marks another person's experience as recorded.
  const cursorsRef = useRef({});
  const spokenRef = useRef(0);
  const runningRef = useRef(false);
  const argsRef = useRef(null);
  argsRef.current = { participants, location, messages, presenceWindows, userDisplayName, ownerEmail, userPresent, roster };

  useEffect(() => {
    if (!enabled) return;
    // What actually happened between people. A narrative line is a lived moment, never a
    // message, so it does not push the count toward the next entry.
    const spoken = (messages || []).filter((m) => m.sender === "user" || m.sender === "character").length;
    if (spoken - spokenRef.current < RECORD_EVERY) return;
    if (runningRef.current) return;
    const current = argsRef.current;
    if (!current?.location?.name || (current.messages || []).length === 0) return;

    runningRef.current = true;
    spokenRef.current = spoken;
    writeSceneLifeEvents({ ...current, fromIndex: 0, characterCursors: cursorsRef.current })
      .then((res) => {
        // Only the people whose entry actually saved are advanced. A failed write leaves
        // that person's experience unrecorded for the next entry, or for the exit.
        (res?.writtenIds || []).forEach((id) => { cursorsRef.current[id] = res.upTo; });
      })
      .catch((err) => {
        console.error("[sceneJournalCadence] ✗ Life Journal entry failed:", err?.message || err);
      })
      .finally(() => { runningRef.current = false; });
  }, [messages.length, enabled]);

  return { cursorsRef };
}