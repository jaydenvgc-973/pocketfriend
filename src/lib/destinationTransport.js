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
 *
 * Belonging is never a name. Which World a place is in comes from its own record — the
 * World record that holds its spaces, or the id link it already carries — so two Worlds
 * that hold cities of the same name stay separate.
 */
import { isWorldLocation } from '@/lib/worlds';

export const DESTINATION_CROSSING_METHODS = new Set(['plane', 'next_scene']);

export const DESTINATION_BLOCK_REASON = 'A Destination is reached by plane or Next Scene only.';

export const isDestinationLocation = (location) => location?.location_type === 'destination';

/** The existing ID links by which a separate place record belongs to a property or World. */
const parentLinkIds = (place) => [place?.same_building_group_id, place?.source_shared_location_id].filter(Boolean);

/**
 * THE WORLD A PLACE BELONGS TO — decided by record identity and the ID links the record
 * already carries, never by a name.
 *
 * A World is the record itself. A place inside it is the record that holds it: its
 * workspaces, residential units, environments and zones are stored inside the World and
 * identified by their own ids, so they belong to it without carrying its name anywhere.
 * A separate record is joined to its World only through the link ids it already has.
 *
 * Names are never membership. One World may hold several cities, a World may carry no city
 * at all, and two unrelated Worlds may hold cities of the same name.
 */
export function worldOf(place, locations = []) {
  if (!place) return null;
  if (isWorldLocation(place)) return place;
  const links = parentLinkIds(place);
  if (links.length === 0) return null;
  return (locations || []).find((l) => isWorldLocation(l) && links.includes(l.id)) || null;
}

/**
 * The Destination a place belongs to: the place itself when it carries the designation,
 * otherwise the Destination World it belongs to by its own record relationships.
 */
export function destinationOf(place, locations = []) {
  if (!place) return null;
  if (isDestinationLocation(place)) return place;
  const world = worldOf(place, locations);
  return world && isDestinationLocation(world) ? world : null;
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