/**
 * useScenePresenceWindows — who was actually in the scene, and when.
 *
 * Lifted out of the Scenes page unchanged. Someone who arrives partway through cannot
 * remember what happened before they got there, and someone who leaves does not remember
 * what came after. Windows are recorded against message positions, which is what the Life
 * Journal reads to build each person's own part of the scene.
 */

import { useEffect, useRef } from "react";

export default function useScenePresenceWindows(participantKey, messagesLengthRef) {
  const windowsRef = useRef({});

  useEffect(() => {
    const at = messagesLengthRef.current;
    const windows = windowsRef.current;
    const present = new Set(participantKey ? participantKey.split(",") : []);
    // Leaving closes the period that was open. It never erases it.
    Object.keys(windows).forEach((id) => {
      const periods = windows[id]?.periods || [];
      const open = periods[periods.length - 1];
      if (!present.has(id) && open && !Number.isInteger(open.to)) open.to = at;
    });
    present.forEach((id) => {
      if (!id) return;
      if (!windows[id]) {
        windows[id] = { periods: [{ from: at }] };
        return;
      }
      // Coming back opens a NEW period. The earlier one keeps its own end, so the time
      // they were away is never treated as time they were present.
      const periods = windows[id].periods || [];
      const open = periods[periods.length - 1];
      if (!open || Number.isInteger(open.to)) periods.push({ from: at });
      windows[id].periods = periods;
    });
  }, [participantKey]);

  return windowsRef;
}