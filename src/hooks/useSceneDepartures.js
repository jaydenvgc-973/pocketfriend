import { useEffect, useRef } from "react";

/**
 * useSceneDepartures
 *
 * Selecting a character never gives the Scenes page authority over where that character is.
 * Their own work, school, sleep, needs, operating hours, vacation and autonomous movement move
 * them through the existing authoritative pathways. This hook reads the result: a participant
 * the authoritative record positively places somewhere else stops participating, and the
 * departure is stated as a fact instead of being used in place of the move.
 *
 * A record without resolved presence information is never removed — a legacy character stays
 * visible and usable, and missing newer fields are never treated as absence.
 */
export default function useSceneDepartures({ location, characters, setSceneParticipants, setMessages }) {
  const departedIdsRef = useRef(new Set());
  const signature = (characters || [])
    .map((c) => `${c.id}:${c.resolved_current_location_id}:${c.resolved_presence_status}:${c.travel_status}`)
    .join("|");

  useEffect(() => {
    if (!location?.id || !(characters || []).length) return;
    const byId = new Map((characters || []).map((c) => [c.id, c]));
    const departedNow = [];

    setSceneParticipants((prev) => prev.filter((p) => {
      const rec = byId.get(p.id);
      if (!rec) return true;
      if (!rec.resolved_current_location_id) return true;
      if (rec.resolved_current_location_id === location.id) return true;
      const status = String(rec.resolved_presence_status || "");
      const leftByAuthority = rec.travel_status === "traveling_to_destination"
        || ["traveling", "at_work", "at_school", "visiting", "under_supervision", "temporary_housing", "incarcerated"].includes(status);
      if (!leftByAuthority) return true;
      if (!departedIdsRef.current.has(p.id)) {
        departedIdsRef.current.add(p.id);
        departedNow.push({ id: p.id, name: p.name, where: rec.resolved_current_location_name || null });
      }
      return false;
    }));

    if (departedNow.length > 0) {
      setMessages((prev) => [...prev, ...departedNow.map((d) => ({
        id: `departure_${d.id}_${Date.now()}`,
        sender: "narrative",
        content: `${d.name} has left ${location.name}${d.where ? ` — now at ${d.where}` : ""}.`,
        timestamp: new Date().toISOString(),
      }))]);
    }
  }, [location?.id, signature]);
}