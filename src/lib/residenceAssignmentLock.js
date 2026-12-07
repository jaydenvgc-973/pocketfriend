/**
 * RESIDENCE ASSIGNMENT LOCK — one individual residence, never its property.
 *
 * The lock is saved on the location record the residence belongs to, in the same
 * per-space map the residence's own assignments already use (`resident_housing_context`,
 * the map that already stores a resident's sleeping space and district reference). It is
 * therefore the same record every account reads, so a shared property carries one lock
 * that applies to everyone — the account that activated it, the location's owner, and any
 * other account with access to the property.
 *
 * It is a residential-ASSIGNMENT restriction only. It never touches movement, access,
 * presence, visiting, overnight stays, or the residence's existing occupants, and it is
 * never applied to an entire property because one residence inside it is locked.
 *
 * Dormitory rooms, prison and jail cells, and hospital rooms keep their own established
 * occupancy rules and never use this lock.
 */

export const UNIT_LOCK_PREFIX = "unit_lock:";

export const unitLockKey = (unitId) => `${UNIT_LOCK_PREFIX}${unitId}`;

/** True when THIS individual residence is locked against additional assignments. */
export function isResidenceLocked(context, unitId) {
  if (!unitId) return false;
  return String((context || {})[unitLockKey(unitId)] || "") === "true";
}

/** The same per-space map with this residence's lock set (true) or removed (false). */
export function withResidenceLock(context, unitId, locked) {
  const next = { ...(context || {}) };
  if (!unitId) return next;
  if (locked) next[unitLockKey(unitId)] = "true";
  else delete next[unitLockKey(unitId)];
  return next;
}

/**
 * Whether this character may be assigned to live in this residence.
 * An activated lock refuses EVERY new assignment, including the account that activated
 * it and the location's owner. Someone already living there keeps their assignment, and
 * may be re-saved to the same residence without being blocked.
 */
export function canAssignResidentToUnit(context, unit, characterId) {
  if (!unit) return false;
  if (!isResidenceLocked(context, unit.unit_id)) return true;
  return (unit.occupant_character_ids || []).includes(characterId);
}

/** The message shown when a locked residence refuses an assignment. */
export function residenceLockNotice(unitName) {
  return `${unitName || "This residence"} is locked against additional residential assignments. Deactivate the Residence Assignment Lock to assign anyone else.`;
}

/** The residence kinds that carry the optional lock. */
export const ASSIGNMENT_LOCK_CATEGORIES = ["home", "hotel", "generic"];

export function supportsAssignmentLock(category) {
  return ASSIGNMENT_LOCK_CATEGORIES.includes(category);
}