/**
 * EMPLOYMENT AUTHORITY — who actually works where, read from the records that already exist.
 *
 * A property that keeps its employment in its own businesses (`workplaces`) is a building,
 * not an employer. Its property-level worker roster, shifts and job titles are the UNION of
 * those businesses — a derived convenience, never an authority of its own. When a business is
 * removed, the people it employed are no longer employed there, and a leftover union entry
 * (an orphaned shift, roster id or job title) must never keep them employed.
 *
 * The authority is the establishment that actually claims the person:
 *   - a property with workplaces → one of those workplaces must claim them;
 *   - any other location         → its own shift / roster, or the person's own occupation link.
 *
 * Nothing here writes, moves or reassigns anything. It only decides whether an existing
 * record is a valid CURRENT employment association.
 */

const hasWorkplaces = (location) =>
  Array.isArray(location?.workplaces) && location.workplaces.some((w) => w?.workplace_id && w?.name);

/** The business inside this property that currently claims this person, or null. */
export function workplaceClaimingCharacter(location, characterId) {
  if (!location || !characterId) return null;
  if (!Array.isArray(location.workplaces)) return null;
  return location.workplaces.find(
    (w) => w?.workplace_id && w?.name && (w.worker_character_ids || []).includes(characterId)
  ) || null;
}

/**
 * The shift that genuinely belongs to this person at this location, or null.
 *
 * On a property that keeps its employment in workplaces, a parent-level shift is only theirs
 * when one of those businesses actually claims them. A shift left behind by a removed
 * business is not their shift.
 */
export function shiftForCharacterAtLocation(location, characterId) {
  if (!location || !characterId) return null;
  if (hasWorkplaces(location) && !workplaceClaimingCharacter(location, characterId)) return null;
  return location.worker_shifts?.[characterId] || null;
}

/**
 * Whether this person is currently employed at this exact location.
 * Residence is never employment, and an obsolete association is never employment.
 */
export function isEmployedAtLocation(character, location) {
  if (!character || !location) return false;

  // A property that keeps its employment in its businesses: only a business that claims
  // them establishes employment here. The property-level roster is the union of those
  // businesses, so it is never read on its own.
  if (hasWorkplaces(location)) {
    return !!workplaceClaimingCharacter(location, character.id);
  }

  // Shift defined at this location
  if (location.worker_shifts?.[character.id]) return true;

  // Occupation linked to this location
  if (character.occupation_location_id === location.id) return true;

  // Additional occupation locations
  if (character.additional_occupation_locations?.some((a) => a.location_id === location.id)) return true;

  // Location record lists this character as a worker here.
  if (location.worker_character_ids?.includes(character.id)) return true;

  return false;
}