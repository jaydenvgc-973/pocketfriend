import { isOnDutyAtLocation } from "@/lib/dutyStatus";

/**
 * useSceneWorkers — who is genuinely ON SHIFT at this location right now.
 *
 * The employment authority decides whether a job here is a current, valid association;
 * authoritative presence decides whether they are actually working here now. Residence is
 * never employment, and a leftover association with a business that no longer exists is
 * never employment.
 */
export function useSceneWorkers({
  location,
  locationId,
  characters = [],
  characterIds = [],
  unifiedPresenceEntities = [],
  homeResidentsPresent = [],
  locationUnits = [],
}) {
  const workerCharacters = (() => {
    if (!location) return [];
    const canonicalLocById = {};
    unifiedPresenceEntities.forEach((e) => { if (e.id) canonicalLocById[e.id] = e.resolved_current_location_id; });
    // One shared duty rule: employment authority, recorded shift and hours, and authoritative
    // physical presence. Observed scenes call the same rule, so the two can never disagree.
    const onShift = characters.filter((c) => {
      if (characterIds.includes(c.id)) return false;
      return isOnDutyAtLocation(c, location, {
        locationId,
        canonicalLocationId: canonicalLocById[c.id] || c.resolved_current_location_id || null,
      });
    });
    if (location.is_confinement_facility || location.category === 'jail_prison') return onShift.slice(0, 4);
    return onShift;
  })();

  const onShiftIds = new Set(workerCharacters.map((w) => w.id));
  // A property's own units are home for their people even when it is a city, not one household.
  const homeResidentIds = new Set([...homeResidentsPresent.map((r) => r.id), ...locationUnits.flatMap((u) => u.occupant_character_ids || [])]);
  const vgcDistributedNpcs = characters.filter((c) => {
    if (!c.character_type) return false;
    if (!['npc', 'family_npc', 'background', 'promoted_npc'].includes(c.character_type)) return false;
    if (characterIds.includes(c.id)) return false;
    if (c.resolved_current_location_id !== locationId) return false;
    if (c.presence_state === 'in_transit') return false;
    return true;
  });

  return { workerCharacters, onShiftIds, homeResidentIds, vgcDistributedNpcs };
}