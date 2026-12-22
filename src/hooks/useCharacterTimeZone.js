import { useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";
import { DEFAULT_TIME_ZONE } from "@/lib/timeZone";
import { loadAccountZoneMap, loadWorldZoneMap, resolveLocationTimeZone } from "@/lib/timeZoneSettings";

/**
 * useCharacterTimeZone
 *
 * The clock this character's own life is read by: their World's World Time when they are inside
 * a World that has one, otherwise the place owner's Application Time, otherwise Eastern Time.
 *
 * It exists so nothing in the app has to assume Eastern Time for a character who is somewhere
 * else. A stated arrival, a stated departure and an established activity all mean the time the
 * person themselves meant — the clock in the place it happens.
 */
export default function useCharacterTimeZone(character) {
  const [timeZone, setTimeZone] = useState(DEFAULT_TIME_ZONE);
  const locationId = character?.resolved_current_location_id || null;
  const ownerEmail = character?.owner_email || null;

  useEffect(() => {
    let cancelled = false;
    if (!locationId && !ownerEmail) return undefined;

    (async () => {
      const [worldZones, accountZones, place] = await Promise.all([
        loadWorldZoneMap(),
        loadAccountZoneMap(),
        locationId
          ? base44.entities.LocationReference
              .filter({ id: locationId }, null, 1)
              .then((rows) => rows?.[0] || null)
              .catch(() => null)
          : Promise.resolve(null),
      ]);
      if (cancelled) return;
      setTimeZone(resolveLocationTimeZone(place, { worldZones, accountZones, ownerZone: ownerEmail }));
    })().catch(() => { /* keep Eastern Time */ });

    return () => { cancelled = true; };
  }, [locationId, ownerEmail]);

  return timeZone;
}