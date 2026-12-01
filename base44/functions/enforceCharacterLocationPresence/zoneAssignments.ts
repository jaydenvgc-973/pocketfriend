/**
 * zoneAssignments — where a person ORDINARILY sleeps, and where they ORDINARILY work.
 *
 * These are read by the sole canonical presence writer so an assignment is not merely an
 * informational label in the Places editor: it is the room the person ordinarily occupies
 * when they sleep at their residence, and the room they ordinarily occupy while working at
 * their workplace.
 *
 * The assignment itself lives on the place, in the per-person map every editor reads and
 * writes (`resident_housing_context`), so there is exactly one value:
 *
 *   sleep_zone:<characterId>
 *   work_zone:<workplaceId|location>:<characterId>
 *
 * A working zone is part of ONE employment assignment — the key names the business — so a
 * second job keeps its own working zone.
 *
 * ORDINARY PLACEMENT ONLY. Nobody is confined to a room: a character may sleep or work
 * anywhere appropriate, and their actual presence always wins over the assignment.
 */

const assignedZoneOf = (place: any, key: string) => {
  const value = (place?.resident_housing_context || {})[key];
  return typeof value === 'string' && value ? value : null;
};

/** A space with exactly one configured room is that room, with no manual choice. */
const onlyZoneOf = (place: any, workplace: any = null) => {
  const names = Array.isArray(workplace?.zone_names) && workplace.zone_names.length > 0
    ? workplace.zone_names
    : (Array.isArray(place?.zones) ? place.zones.map((z: any) => z?.zone_name).filter(Boolean) : []);
  return names.length === 1 ? names[0] : null;
};

/** The room this character ordinarily sleeps in at THIS residence. */
export const resolveAssignedSleepZone = (home: any, character: any) => {
  if (!home || !character?.id) return null;
  const saved = assignedZoneOf(home, `sleep_zone:${character.id}`);
  if (saved) return saved;
  const unit = (home.residential_units || []).find((u: any) => (u.occupant_character_ids || []).includes(character.id));
  const legacy = (unit?.usual_sleeping_zone || {})[character.id] || (home?.usual_sleeping_zone || {})[character.id];
  if (legacy) return legacy;
  return onlyZoneOf(home, unit);
};

/** The room this character ordinarily works in, at THIS employment assignment. */
export const resolveAssignedWorkZone = (workLoc: any, character: any, workplace: any = null) => {
  if (!workLoc || !character?.id) return null;
  const saved = assignedZoneOf(workLoc, `work_zone:${workplace?.workplace_id || 'location'}:${character.id}`);
  if (saved) return saved;
  return onlyZoneOf(workLoc, workplace);
};