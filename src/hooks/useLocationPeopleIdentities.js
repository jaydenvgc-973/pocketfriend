import { useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";

/**
 * useLocationPeopleIdentities — the actual identities of the people already assigned to a
 * location, resolved on the server for those the account cannot read directly (an
 * employee or resident belonging to another account).
 *
 * The location's own record is the authorization, so nothing outside its existing
 * assignments is ever resolved. A missing identity simply leaves the id unresolved — it
 * never blocks the form and never substitutes a different character.
 */
export default function useLocationPeopleIdentities({ locationId, ids = [] }) {
  const [peopleById, setPeopleById] = useState({});
  const key = [...new Set((ids || []).filter(Boolean))].sort().join(",");

  useEffect(() => {
    if (!locationId || !key) { setPeopleById({}); return; }
    let cancelled = false;
    base44.functions
      .invoke("resolveLocationPeopleIdentities", { location_id: locationId, ids: key.split(",") })
      .then((res) => {
        if (cancelled) return;
        const map = {};
        (res?.data?.people || []).forEach((p) => { if (p?.id) map[p.id] = p; });
        setPeopleById(map);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [locationId, key]);

  return peopleById;
}