/**
 * destinationTransport.js — the Destination boundary rule for Scenes transitions.
 *
 * A Destination (LocationReference.location_type === 'destination') is crossed by plane or
 * through Next Scene. A personal vehicle, taxi, bus, train or walking is not a way to cross
 * a Destination boundary — in either direction, and between two Destinations. Ordinary
 * travel between places inside the same Destination is never restricted: a hotel guest may
 * still take a taxi to a restaurant, the beach or the airport.
 *
 * This file is a rule, not an interface. It is read by the Scenes transition (the
 * destination list and the confirmed ride) and by the Travel page's existing Vacation Mode
 * eligibility check.
 */

export const DESTINATION_CROSSING_METHODS = new Set(['plane', 'next_scene']);

export const DESTINATION_BLOCK_REASON = 'A Destination is reached by plane or Next Scene only.';

export const isDestinationLocation = (location) => location?.location_type === 'destination';

/**
 * The Destination a place belongs to: the place itself when it carries the designation,
 * otherwise the Destination whose name is that place's own saved City.
 */
export function destinationOf(place, locations = []) {
  if (!place) return null;
  if (isDestinationLocation(place)) return place;
  const city = String(place.city || '').trim().toLowerCase();
  if (!city) return null;
  return (locations || []).find(
    (l) => isDestinationLocation(l) && String(l.name || '').trim().toLowerCase() === city
  ) || null;
}

/** True when this transition crosses a Destination boundary, in either direction. */
export function crossesDestinationBoundary(origin, destination, locations = []) {
  const from = destinationOf(origin, locations);
  const to = destinationOf(destination, locations);
  if (!from && !to) return false;
  return (from?.id || null) !== (to?.id || null);
}

/**
 * True when the chosen method cannot make this transition.
 * `next_scene` is the plain scene transition, so it is always permitted.
 */
export function isMethodBlockedAtDestination(methodId, origin, destination, locations = []) {
  if (!crossesDestinationBoundary(origin, destination, locations)) return false;
  return !DESTINATION_CROSSING_METHODS.has(methodId || 'next_scene');
}

/**
 * Existing Vacation Mode eligibility: Vacation Mode must be on for this character, and this
 * exact Destination must be part of their own vacation configuration. Vacation Mode alone
 * never authorizes every Destination.
 */
export function isVacationEligibleForDestination(character, destination) {
  if (!character || !destination?.id) return false;
  if (character.vacation_mode !== true) return false;
  const ids = Array.isArray(character.vacation_location_ids) ? character.vacation_location_ids : [];
  return ids.includes(destination.id) || character.vacation_home_location_id === destination.id;
}