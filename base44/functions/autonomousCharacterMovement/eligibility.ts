/**
 * WHO THE MOVEMENT CYCLE MAY CONSIDER.
 *
 * A character moves from somewhere they legitimately are. A permanent home is the
 * ordinary case, but it is not the only one: a vacationing guest away from their
 * permanent home carries no home field while they are away, and a character staying in
 * temporary housing is equally somewhere real. Requiring a home field dropped those
 * characters before the loop ever ran, so a guest could never leave their hotel room.
 *
 * This is eligibility to be CONSIDERED, never permission to go anywhere — where a
 * character may actually move is decided by the destination rules.
 */
export function isMovementEligible(c: any): boolean {
  if (!c || !c.owner_email) return false;
  if (c.status === 'deleted' || c.status === 'soft_deleted' || c.status === 'moved_away') return false;
  if (c.diagnostic_only || c.exclude_from_homepage) return false;

  const hasHome = !!c.current_home_location_id
    || (!!c.resolved_current_location_id && c.resolved_location_type === 'home');

  const legitimatelyStaying = !!c.resolved_current_location_id && (
    !!c.vacation_home_location_id
    || c.resolved_presence_status === 'visiting'
    || c.resolved_presence_status === 'temporary_housing'
    || c.resolved_location_type === 'temporary_housing'
  );

  return hasHome || legitimatelyStaying;
}