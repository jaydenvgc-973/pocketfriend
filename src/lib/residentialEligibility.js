/**
 * residentialEligibility — which locations may be assigned as a character's home.
 *
 * Sharing a place for visits, employment, services, recreation or transportation is not
 * residential eligibility. A location qualifies only when:
 *
 *   1. it belongs to the signed-in account, or
 *   2. it carries the established shared-residence designation (Gateway House, or a
 *      property its owner marked as a shared residence — the same designation every
 *      other shared-residency reader already uses).
 *
 * The two authorized full-access accounts are the only exceptions. They are identified by
 * their established user IDs, which are the accounts' own identities.
 */
import { isSharedResidencyLocation } from "@/lib/sharedResidency";

export const FULL_HOME_ACCESS_USER_IDS = new Set([
  "69bfd8da2f47364437a2deab", // murqart@gmail.com — administrator
  "69dc11160b6a8c4e19937fac", // adobevgc@gmail.com
]);

export function hasFullHomeAccess(currentUser) {
  return !!currentUser?.id && FULL_HOME_ACCESS_USER_IDS.has(String(currentUser.id));
}

/** True when this account may assign this location as a character's home. */
export function canAssignAsHome(location, currentUser) {
  if (!location) return false;
  if (hasFullHomeAccess(currentUser)) return true;
  const email = String(currentUser?.email || "").toLowerCase();
  const ownerEmail = String(location.owner_email || "").toLowerCase();
  const createdBy = String(location.created_by || "").toLowerCase();
  const ownedByAccount = !!email && (ownerEmail ? ownerEmail === email : createdBy === email);
  if (ownedByAccount) return true;
  return isSharedResidencyLocation(location);
}

/** The locations this account may choose from — its own, and designated shared residences. */
export function eligibleHomeLocations(locations, currentUser) {
  return (locations || []).filter((location) => canAssignAsHome(location, currentUser));
}