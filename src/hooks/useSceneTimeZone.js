/**
 * useSceneTimeZone — which clock the place the scene is standing in reads by.
 *
 * One answer, resolved from the two configurations that already exist: the World's own
 * World Time when the place is a World, otherwise the place owner's Application Time.
 *
 * A standalone place belonging to another account is resolved through the server, which
 * reads that owner's own configuration without exposing the account. The visiting
 * account's Application Time is never substituted for it. Nothing here changes an
 * instant; it only says which clock the moment is read by.
 */

import { useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";
import { DEFAULT_TIME_ZONE } from "@/lib/timeZone";
import { loadAccountTimeZone, loadWorldZoneMap, resolveLocationTimeZone } from "@/lib/timeZoneSettings";
import { isWorldLocation } from "@/lib/worlds";

export default function useSceneTimeZone(location, currentUser) {
  const [accountZone, setAccountZone] = useState(DEFAULT_TIME_ZONE);
  const [worldZones, setWorldZones] = useState({});
  const [ownerZone, setOwnerZone] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const [account, worlds] = await Promise.all([
        loadAccountTimeZone(currentUser?.email).catch(() => DEFAULT_TIME_ZONE),
        loadWorldZoneMap().catch(() => ({})),
      ]);
      if (cancelled) return;
      setAccountZone(account);
      setWorldZones(worlds);
    };
    load();
    return () => { cancelled = true; };
  }, [currentUser?.email]);

  // The applicable owner's Application Time, when the place is not ours.
  useEffect(() => {
    if (!location?.id || isWorldLocation(location) || location.time_zone) { setOwnerZone(null); return; }
    const viewer = String(currentUser?.email || "").toLowerCase();
    const owner = String(location.owner_email || "").toLowerCase();
    if (owner && owner === viewer) { setOwnerZone(null); return; }
    let cancelled = false;
    base44.functions.invoke("resolvePlaceTimeZone", { location_id: location.id })
      .then((res) => { if (!cancelled) setOwnerZone(res?.data?.time_zone || null); })
      .catch(() => { if (!cancelled) setOwnerZone(null); });
    return () => { cancelled = true; };
  }, [location?.id, location?.owner_email, currentUser?.email]);

  // Our own place is read by our own Application Time; someone else's by theirs.
  const viewer = String(currentUser?.email || "").toLowerCase();
  const owner = String(location?.owner_email || "").toLowerCase();
  const ownPlaceZone = !isWorldLocation(location) && !location?.time_zone && (!owner || owner === viewer)
    ? accountZone
    : ownerZone;

  return resolveLocationTimeZone(location, { worldZones, ownerZone: ownPlaceZone });
}