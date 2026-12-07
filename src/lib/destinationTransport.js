/**
 * destinationTransport.js
 *
 * A Destination location (LocationReference.location_type === 'destination') is reached by
 * plane or through Next Scene. Ground transport from outside it — a personal vehicle, taxi,
 * bus, train or walking — is not a way to enter a destination, so those methods are refused
 * for the entry itself. This never affects travel between places already inside the
 * destination, and it never affects an ordinary location that carries no Destination
 * designation.
 *
 * The same rule is read by the Travel page (to leave the destination visible but disabled)
 * and by the travel guards (so the refusal is real, not only visual).
 */

export const TRANSPORT_METHODS = [
  { id: 'plane', label: 'Plane', emoji: '✈️' },
  { id: 'next_scene', label: 'Next Scene', emoji: '🎬' },
  { id: 'personal_vehicle', label: 'Personal Vehicle', emoji: '🚗' },
  { id: 'taxi', label: 'Taxi', emoji: '🚕' },
  { id: 'bus', label: 'Bus', emoji: '🚌' },
  { id: 'train', label: 'Train', emoji: '🚆' },
  { id: 'walking', label: 'Walking', emoji: '🚶' },
];

// Only these two methods enter a Destination from outside it.
export const DESTINATION_ENTRY_METHODS = new Set(['plane', 'next_scene']);

export const isDestinationLocation = (location) => location?.location_type === 'destination';

/**
 * Is this travel an ENTRY into a destination from outside it?
 * originLocationId is where the traveller currently is; when they are already inside the
 * destination, local transport between its own places stays available.
 */
export function isDestinationEntry(location, originLocationId = null) {
  if (!isDestinationLocation(location)) return false;
  if (originLocationId && originLocationId === location.id) return false;
  return true;
}

/**
 * True when the chosen transport method cannot enter this destination.
 * A Destination stays visible in the list; it is only disabled.
 */
export function isDestinationBlocked(location, method, originLocationId = null) {
  if (!isDestinationEntry(location, originLocationId)) return false;
  return !DESTINATION_ENTRY_METHODS.has(method || 'plane');
}

export const DESTINATION_BLOCK_REASON = 'A Destination is reached by plane or Next Scene only.';