/**
 * zoneAssignments — where a person predominantly SLEEPS, and where they predominantly WORK.
 *
 * ONE record per assignment, kept on the place itself in the property's existing
 * `resident_housing_context` map (a per-person string map the place already carries).
 * Every editor that shows an assignment reads and writes this same key, so two editing
 * areas can never hold contradicting values:
 *
 *   sleep_zone:<characterId>                     the room they usually sleep in
 *   work_zone:<workplaceId|location>:<characterId>  the room they usually work in
 *
 * A working zone is part of ONE employment assignment: the key names the business the
 * person is employed by, so two jobs at the same property keep independent working zones.
 *
 * These are ordinary placement preferences, never confinement: a character may still use
 * every other room of the residence or workplace, and may fall asleep or work somewhere
 * else whenever circumstances warrant it.
 */

export const sleepZoneKey = (characterId) => `sleep_zone:${characterId}`;

export const workZoneKey = (characterId, workplaceId) =>
  `work_zone:${workplaceId || "location"}:${characterId}`;

/** The saved value for a key, or "" when nothing is assigned. */
export function readZoneAssignment(context, key) {
  const value = (context || {})[key];
  return typeof value === "string" ? value : "";
}

/** A new context map with this one assignment set (or cleared when the zone is empty). */
export function writeZoneAssignment(context, key, zoneName) {
  const next = { ...(context || {}) };
  if (zoneName) next[key] = zoneName;
  else delete next[key];
  return next;
}

/**
 * The spaces belonging to ONE residence or ONE business — its own configured rooms, never
 * the parent property's other rooms, other apartments or other businesses.
 */
export function zoneNamesOf(space) {
  const names = Array.isArray(space?.zone_names) && space.zone_names.length > 0
    ? space.zone_names
    : (space?.zone_name ? [space.zone_name] : []);
  return [...new Set(names.filter(Boolean))];
}

/**
 * The zone a person ordinarily occupies here.
 * Their own choice wins; a space that has only one configured room is that room
 * automatically. A saved zone that no longer exists is never shown as the assignment.
 */
export function effectiveZone(zoneNames = [], assigned = "") {
  if (assigned && zoneNames.includes(assigned)) return assigned;
  if (!assigned && zoneNames.length === 1) return zoneNames[0];
  return "";
}