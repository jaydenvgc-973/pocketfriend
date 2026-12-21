import { getCharacterLivePresence, resolveCharacterLocation } from '@/lib/locationResolutionEngine';

/**
 * residentPresence — is this resident PHYSICALLY at this place right now?
 *
 * A dwelling assignment says where someone lives. It never says they are there. The stored
 * `resolved_presence_status` can lag a schedule change, so it is not used alone: the same
 * schedule-, sleep- and travel-anchored resolution that the Home card, the Travel card and
 * the Who's Here status line already read is the authority here too.
 *
 * A resident who is working, at school, traveling, on vacation elsewhere, hospitalized or
 * incarcerated is NOT here, whatever their assigned residence is.
 */

/** Presence states that mean the person is at home rather than somewhere else. */
const AT_HOME_STATES = ['home', 'sleeping', 'napping', 'resting', 'temporary_housing'];

export function isResidentPhysicallyHere(character, location, locationMap = {}) {
  if (!character || !location?.id) return false;

  // Where the schedule-, sleep- and travel-anchored resolution actually places them.
  // A vacation home, another residence or another property is never this one.
  const resolved = resolveCharacterLocation(character, locationMap);
  if (resolved?.locationId && resolved.locationId !== location.id) return false;

  // Inside a World every internal space shares the World's location id, so an explicit
  // resolved location naming another property still rules this place out.
  const storedId = character.resolved_current_location_id;
  if (storedId && storedId !== location.id) return false;

  const live = getCharacterLivePresence(character, locationMap);
  return AT_HOME_STATES.includes(live.status);
}