/**
 * Shared residency identity.
 *
 * Gateway House is the administrator-shared residential property where characters
 * belonging to different user accounts may live together. It is identified by its
 * stable canonical location key — never by name matching.
 *
 * A property's owner may designate one more place as a shared residence with the
 * `shared_residence` venue type (e.g. a university with on-campus housing). The
 * designation is stored on the location record itself, so every authorized account
 * reads the same answer — it is never decided by who is looking.
 */
export const GATEWAY_HOUSE_KEY = "gateway_house";
export const SHARED_RESIDENCE_VENUE_TYPE = "shared_residence";

/** True for the administrator's own Gateway House. */
export function isGatewayResidency(location) {
  return location?.canonical_location_key === GATEWAY_HOUSE_KEY;
}

/** True for a property designated as a shared residence, across accounts. */
export function isSharedResidencyLocation(location) {
  if (!location) return false;
  if (isGatewayResidency(location)) return true;
  return (location.venue_types || []).includes(SHARED_RESIDENCE_VENUE_TYPE);
}