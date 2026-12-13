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
    Object.keys(windows).forEach((id) => {
      if (!present.has(id) && !Number.isInteger(windows[id].to)) windows[id].to = at;
    });
    present.forEach((id) => {
      if (!id) return;
      if (!windows[id]) windows[id] = { from: at };
      else if (Number.isInteger(windows[id].to)) delete windows[id].to; // came back
    });
  }, [participantKey]);

  return windowsRef;
}