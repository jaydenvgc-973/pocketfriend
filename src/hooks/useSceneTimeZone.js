/**
 * useSceneTimeZone — which clock the place the scene is standing in reads by.
 *
 * One answer, resolved from the two configurations that already exist: the World's own
 * World Time when the place is a World, otherwise the place owner's Application Time.
 * Nothing here changes an instant; it only says which clock the moment is read by.
 */

import { useEffect, useState } from "react";
import { DEFAULT_TIME_ZONE } from "@/lib/timeZone";
import { loadAccountTimeZone, loadWorldZoneMap, resolveLocationTimeZone } from "@/lib/timeZoneSettings";

export default function useSceneTimeZone(location, currentUser) {
  const [accountZone, setAccountZone] = useState(DEFAULT_TIME_ZONE);
  const [worldZones, setWorldZones] = useState({});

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

  return resolveLocationTimeZone(location, { accountZone, worldZones });
}