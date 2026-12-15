/**
 * jobApplications — the staffing rules and business identity the Scenes strip and the
 * Location page both read.
 *
 * This module only READS the employment records the app already keeps:
 *   - a standalone business's roster is the location's own worker_character_ids
 *   - a workspace's roster is that workplace's own worker_character_ids
 * Nothing here hires, fires or reassigns anyone. Acceptance goes through the existing
 * employment assignment in reviewJobApplication.
 */
import { getWorkplaceById, getLocationWorkplaces } from '@/lib/locationWorkspaces';

/** A business is fully staffed at six assigned employees. */
export const MAX_EMPLOYEES = 6;

/** Three assigned employees means the place has enough staff. */
export const SUFFICIENT_EMPLOYEES = 3;

export const DAY_LABELS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

// Categories whose own space is a business someone can be hired into. A home, a park, an
// airport and a jail are not, and a property that merely contains businesses is not the
// business — only its resolved workspace is.
const BUSINESS_CATEGORIES = new Set([
  'workplace', 'business', 'food_drink', 'gym', 'social', 'grocery',
  'medical', 'hotel', 'education', 'school',
]);

/**
 * Every character assigned to this business, whoever their account is.
 * Mirrors the roster the Location page already reads: the worker list, the titles it
 * keeps per worker and the shifts it keeps per worker. An employee who is at home, off
 * duty or travelling is still assigned and still counts.
 */
export function employeeIdsFor(location, workplace = null) {
  if (workplace) return [...new Set((workplace.worker_character_ids || []).filter(Boolean))];
  const ids = new Set([
    ...(location?.worker_character_ids || []),
    ...Object.keys(location?.worker_job_titles || {}),
    ...Object.keys(location?.worker_shifts || {}),
  ].filter(Boolean));
  return [...ids];
}

export function staffingState(employeeCount) {
  if (employeeCount >= MAX_EMPLOYEES) return 'full';
  if (employeeCount >= SUFFICIENT_EMPLOYEES) return 'sufficient';
  return 'understaffed';
}

/** "Fully staffed · 6 employees", "Sufficiently staffed · 4 employees", … */
export function staffingLabel(employeeCount) {
  const state = staffingState(employeeCount);
  const people = `${employeeCount} ${employeeCount === 1 ? 'employee' : 'employees'}`;
  if (state === 'full') return `Fully staffed · ${people}`;
  if (state === 'sufficient') return `Sufficiently staffed · ${people}`;
  return `Understaffed · ${people}`;
}

/** Does this account own the hiring business? */
export function ownsBusiness(location, user) {
  if (!location || !user?.email) return false;
  return location.owner_email === user.email || location.created_by === user.email;
}

/**
 * The business or workspace this visit is at, with its staffing, or null when this place
 * is not a business at all.
 * Each entry: { locationId, workplaceId, businessName, locationName, ownerEmail,
 *               employeeIds, employeeCount, staffing, fullyStaffed, canApply, isOwner }
 */
export function resolveEmploymentTarget(location, spaceId, user = null) {
  if (!location) return null;
  if (location.is_confinement_facility) return null;

  const workplace = getWorkplaceById(location, spaceId) || null;
  const category = String(workplace?.business_category || location.category || '').toLowerCase();
  const isBusinessPlace = !!workplace || BUSINESS_CATEGORIES.has(category);
  const workplaces = getLocationWorkplaces(location);
  // A place is hiring either because it IS a business, or because it CONTAINS businesses.
  // A home, a park or an airport terminal is not itself the business inside it.
  if (!isBusinessPlace && workplaces.length === 0) return null;

  const isOwner = ownsBusiness(location, user);
  // A shared business accepts applications from any account. A private business of
  // another account is never one of this character's eligible workplaces.
  const reachable = isOwner || location.scope === 'shared' || location.is_generic_shared === true;

  // A property that only contains businesses: the applicant chooses which business inside
  // it they are applying to, and each one carries its own roster and staffing.
  if (!isBusinessPlace) {
    const businesses = workplaces.map((w) => {
      const ids = employeeIdsFor(location, w);
      return {
        workplaceId: w.workplace_id,
        name: w.name,
        employeeIds: ids,
        employeeCount: ids.length,
        staffing: staffingState(ids.length),
        fullyStaffed: ids.length >= MAX_EMPLOYEES,
      };
    });
    return {
      locationId: location.id,
      workplaceId: null,
      businessName: location.name,
      locationName: location.name,
      ownerEmail: location.owner_email || location.created_by || '',
      employeeIds: [],
      employeeCount: 0,
      staffing: 'understaffed',
      fullyStaffed: false,
      canApply: reachable,
      isOwner,
      businesses,
    };
  }

  const employeeIds = employeeIdsFor(location, workplace);
  const employeeCount = employeeIds.length;

  return {
    locationId: location.id,
    workplaceId: workplace?.workplace_id || null,
    businessName: workplace?.name?.trim() || location.name,
    locationName: location.name,
    ownerEmail: location.owner_email || location.created_by || '',
    employeeIds,
    employeeCount,
    staffing: staffingState(employeeCount),
    fullyStaffed: employeeCount >= MAX_EMPLOYEES,
    canApply: reachable,
    isOwner,
    businesses: [],
  };
}

/** "Mo, Tu, We · 9:00 AM – 5:00 PM" */
export function shiftLabel(days = [], startTime = '', endTime = '') {
  const dayText = (days || []).length > 0
    ? (days || []).map((d) => DAY_LABELS[d]).filter(Boolean).join(', ')
    : 'No days set';
  const timeText = startTime && endTime ? `${formatTime(startTime)} – ${formatTime(endTime)}` : 'No hours set';
  return `${dayText} · ${timeText}`;
}

export function formatTime(value) {
  const [h, m] = String(value || '').split(':').map(Number);
  if (Number.isNaN(h)) return value || '';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  const suffix = h < 12 ? 'AM' : 'PM';
  return `${hour12}:${String(m || 0).padStart(2, '0')} ${suffix}`;
}

/** What the applicant sees about their own application, in plain words. */
export function applicationStatusText(application) {
  if (!application) return '';
  if (application.status === 'pending') return 'Waiting for a call back';
  if (application.status === 'accepted') return 'Got the job';
  if (application.decision_reason === 'expired_after_one_week') return 'Did not get the job after waiting';
  return 'Did not get the job';
}