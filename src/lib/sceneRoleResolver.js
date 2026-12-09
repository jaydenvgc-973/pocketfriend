/**
 * SHARED SCENE ROLE CLASSIFIER
 *
 * Single source of truth for role classification in Scene image generation
 * and Who's Here dropdown. Consumes the authoritative resolved_presence_status
 * from the travel presence resolver (resolveTravelPresenceEntities).
 *
 * PRIORITY (authoritative states override employment):
 *   1. hospitalized → patient
 *   2. incarcerated / confined / house_arrest → inmate
 *   3. employed at THIS exact location + actually on shift here → employee
 *   4. home resident at this location → home resident
 *   5. otherwise physically present → visitor
 *
 * A generic work schedule for ANOTHER location never counts as employment here.
 * Hospitalization and incarceration always override employment.
 */

export const PATIENT_STATUSES = ['hospitalized'];
export const INMATE_STATUSES = ['incarcerated', 'confined', 'house_arrest'];

/**
 * Classify a single person into their authoritative Scene role.
 *
 * @param {Object} person - must carry resolved_presence_status (from resolver or DB)
 * @param {Object} opts
 * @param {Set} opts.onShiftAtLocationIds - IDs of characters employed + on-shift at THIS location
 * @param {Set} opts.homeResidentIds - IDs of characters who are home residents here
 * @returns {string|null} 'patient' | 'inmate' | 'on-shift employee' | 'home resident' | 'visitor' | null
 */
export function resolveSceneRole(person, opts = {}) {
  if (!person) return null;
  const { onShiftAtLocationIds = new Set(), homeResidentIds = new Set() } = opts;

  // 1. Active hospitalization overrides everything
  if (PATIENT_STATUSES.includes(person.resolved_presence_status)) return 'patient';

  // 2. Active incarceration / confinement
  if (INMATE_STATUSES.includes(person.resolved_presence_status)) return 'inmate';

  // 3. Employed at this exact location + on shift
  if (onShiftAtLocationIds.has(person.id)) return 'on-shift employee';

  // 4. Home resident
  if (homeResidentIds.has(person.id)) return 'home resident';

  // 5. Otherwise present → visitor
  return 'visitor';
}

/**
 * Check whether a character is actually employed at a specific location
 * (not merely having a generic work schedule somewhere).
 *
 * The decision lives in the shared employment authority, which reads the same records:
 *   - A shift defined in location.worker_shifts[characterId]
 *   - occupation_location_id === location.id
 *   - additional_occupation_locations includes location.id
 *   - location.worker_character_ids includes the character
 *
 * RESIDENCE IS NOT EMPLOYMENT, AND AN OBSOLETE ASSOCIATION IS NOT EMPLOYMENT. A property
 * that keeps businesses inside it is a building, not an employer: its property-level
 * roster, shifts and job titles are the union of those businesses' staff. On such a
 * property only a business that actually claims this character establishes employment —
 * a leftover entry from a removed business never does.
 */
export { isEmployedAtLocation } from '@/lib/employmentAuthority';