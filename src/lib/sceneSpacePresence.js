/**
 * sceneSpacePresence — WHO IS ACTUALLY INSIDE THE SPACE THIS SCENE OCCUPIES.
 *
 * This adds no presence system. It reads what the app already resolves:
 *   - the authoritative presence of every character (resolved location + presence status),
 *   - the space assignments Places already stores (residential units, hotel stays,
 *     the businesses that employ people),
 * and answers one question the Scenes page needs: is this person physically in the room,
 * suite, business or communal space the scene is standing in right now?
 *
 * Living in a property, being listed in Who's Here, or sharing a parent World is never
 * presence in a specific space. A person at work inside the property is at that business,
 * not in the apartment next to it; a person visiting elsewhere in the World is not in their
 * room; and no record places anyone inside one specific communal space of a property, so
 * nobody is claimed to be there.
 */
import { getUnitById } from '@/lib/residentialUnits';
import { getWorkplaceById } from '@/lib/locationWorkspaces';
import { getCommunalSpaceBySpaceId } from '@/lib/communalSpaces';
import { activeGuestsOf } from '@/lib/hotelStay';

// Presence states that mean "at this residence, inside it" — being home, asleep, resting,
// or recovering. Everything else (at work, at school, visiting, away, hospitalized,
// confined, traveling) places the person elsewhere in the property or outside it.
const RESIDENTIAL_STATUSES = new Set([
  'home', 'sleeping', 'napping', 'resting', 'passed_out', 'temporary_housing',
]);

/**
 * THE SPACE THE PERSON'S OWN PRESENCE RECORD NAMES, for this location only.
 *
 * Read from the character record's presence_space_id (written by an actual movement) and,
 * when the resolver has already surfaced it, from the resolved space on the presence
 * entity. A space belonging to another place is never applied here.
 */
export function recordedSpaceOf(person, presenceById, locationId) {
  const resolved = (presenceById && presenceById.get(person?.id)) || null;
  const raw = person?.presence_space_location_id === locationId ? person?.presence_space_id : null;
  const fromResolved = resolved?.resolved_space_unit_id || null;
  return raw || fromResolved || null;
}

/** The authoritative presence fields for one person, from the resolver when it has them. */
function presenceFor(person, presenceById) {
  const resolved = (presenceById && presenceById.get(person?.id)) || null;
  return {
    locationId: resolved?.resolved_current_location_id ?? person?.resolved_current_location_id ?? null,
    status: resolved?.resolved_presence_status ?? person?.resolved_presence_status ?? null,
  };
}

/**
 * Is this person physically inside the specific space this scene occupies?
 *
 * `spaceId` is the existing space key a visit already carries: a residential unit's
 * unit_id, a business's `workspace:<workplace_id>` id, or a communal space's id.
 * Returns false for any space that carries no record of occupancy.
 */
export function isCharacterInSceneSpace({ location, spaceId, person, presenceById = null }) {
  if (!location?.id || !spaceId || !person?.id) return false;
  const { locationId, status } = presenceFor(person, presenceById);
  // They must at least be at this property. Another location in the same World is not it.
  if (locationId !== location.id) return false;

  // PHYSICAL PRESENCE DECIDES FIRST. The space a movement actually recorded is where the
  // person is standing — a restaurant, a rooftop, a communal space, someone else's suite.
  // Living in the property, being employed at one of its businesses, or being a registered
  // guest never places anyone in a space; only the recorded move does. Someone whose
  // presence names a different space of this same property is in that other space.
  const recorded = recordedSpaceOf(person, presenceById, location.id);
  if (recorded) return recorded === spaceId;

  // ONE BUSINESS: its own people, working there now.
  const workplace = getWorkplaceById(location, spaceId);
  if (workplace) {
    const claims = (workplace.worker_character_ids || []).includes(person.id);
    return claims && status === 'at_work';
  }

  // ONE LIVING SPACE: an assigned occupant, or a guest whose stay has not checked out.
  const unit = getUnitById(location, spaceId);
  if (!unit) return false;
  const assigned = (unit.occupant_character_ids || []).includes(person.id);
  const guest = activeGuestsOf(location?.resident_housing_context, unit.unit_id).some((s) => s.id === person.id);
  if (!assigned && !guest) return false;
  // They are inside this room only while their presence is a residential one. At work, at
  // school, visiting another part of the property, or away means they are not in it.
  return RESIDENTIAL_STATUSES.has(status);
}

/** The ids of the people physically inside this space right now. */
export function getSceneSpacePresentIds({ location, spaceId, people = [], presenceById = null }) {
  if (!location?.id || !spaceId) return [];
  return (people || [])
    .filter((p) => p?.id && isCharacterInSceneSpace({ location, spaceId, person: p, presenceById }))
    .map((p) => p.id);
}