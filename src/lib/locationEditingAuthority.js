/**
 * locationEditingAuthority — who may change a place.
 *
 * A character living somewhere is not that place's owner. Residential occupancy, visiting,
 * working, a family tie or a relationship never grants editing authority. The authority is
 * the one Places already applies: the account that owns the record, the account that created
 * it, and an administrator.
 *
 * This module only reads that authority so the design experience can show the same answer in
 * its controls that the record's own access rules enforce on save. It creates no new
 * permission and redefines none.
 */

export function locationOwnerEmail(location) {
  return location?.owner_email || location?.created_by || null;
}

export function canEditLocation(location, user) {
  if (!location || !user) return false;
  if (user.role === 'admin') return true;
  const email = user.email;
  if (!email) return false;
  if (location.owner_email && location.owner_email === email) return true;
  if (location.created_by && location.created_by === email) return true;
  // A record saved before owner_email existed is still the creator's own place.
  if (!location.owner_email && !location.created_by) return false;
  return false;
}

export function editDeniedReason(location) {
  if (!location) return 'This place could not be loaded.';
  return 'Only the account that owns this place can change its decoration. Living in a shared residence does not grant editing authority.';
}