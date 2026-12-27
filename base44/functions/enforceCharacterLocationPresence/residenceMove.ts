/**
 * residenceMove — the DESTINATION of a step from a workspace back into the residence that
 * sits inside the same property.
 *
 * Living and working in one building are different circumstances, and returning to the
 * residence is a MOVE: it has a destination. That destination is the unit or residential
 * environment this person's own record occupies in the property, resolved from the
 * property's own existing assignments. Releasing the workspace alone would leave them
 * standing in a building with no space, which is not an arrival.
 *
 * Nothing is created, reclassified or reassigned here — this only reads the assignment the
 * property already holds and names the space it already names.
 */
import { ownLivingSpaceOf } from './sleepResolution.ts';
import { resolveAssignedSleepZone } from './zoneAssignments.ts';

export function resolveInternalResidenceCommit(location, character, locationId) {
  const residence = ownLivingSpaceOf(location, character);
  if (!residence) return null;
  return {
    resolved_current_location_id: locationId,
    resolved_current_location_name: character?.resolved_current_location_name || 'Home',
    resolved_location_type: 'home',
    resolved_presence_status: 'home',
    resolved_source_reason: 'internal_movement_to_residence',
    resolved_last_updated_at: new Date().toISOString(),
    resolved_zone: resolveAssignedSleepZone(location, character),
    presence_space_id: residence.space_id,
    presence_space_name: residence.space_name,
    presence_space_location_id: locationId,
    presence_stay_lock: false,
    presence_stay_lock_reason: null,
  };
}