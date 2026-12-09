import { isCharacterAtWork } from "@/lib/workScheduleUtils";
import { isCharacterAsleep } from "@/lib/sleepUtils";
import { isEmployedAtLocation } from "@/lib/sceneRoleResolver";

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
    const onShift = characters.filter((c) => {
      if (characterIds.includes(c.id)) return false;
      if (isCharacterAsleep(c)) return false;
      if (c.resolved_presence_status === 'hospitalized') return false;
      if (['incarcerated', 'confined', 'house_arrest'].includes(c.resolved_presence_status)) return false;
      if (!isEmployedAtLocation(c, location)) return false;
      // Authoritative presence outranks a descriptive activity line: records that place them
      // at work HERE mean they are on shift here, even if an earlier activity string says home.
      if (!isCharacterAtWork(c, location) && !(c.resolved_presence_status === 'at_work' && (canonicalLocById[c.id] || c.resolved_current_location_id) === locationId)) return false;
      const canonicalLocId = canonicalLocById[c.id] || c.resolved_current_location_id;
      if (canonicalLocId && canonicalLocId !== locationId) return false;
      return true;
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