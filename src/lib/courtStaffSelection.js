/**
 * courtStaffSelection.js — the courthouse's own professionals, and whether they are on duty.
 *
 * A courthouse employs a Judge and its court officials. Those are employment assignments on
 * the location record, not case participants: the Judge who hears a case is the person the
 * courthouse hired to judge, resolved from the place's own worker assignments. Nothing is
 * created, assigned or changed here, and this never decides who is a defendant, an attorney,
 * a witness or a juror.
 *
 * Working status uses the established employment information, in this order:
 *   1. the shift recorded on this place's own employment assignment (worker_shifts)
 *   2. the character's own established work schedule (work_days / work_start_time / work_end_time)
 *   3. authoritative presence — at work in this place right now
 * When none of them states anything, availability is UNKNOWN. Unknown is not "working" and
 * it is not "off duty": a lookup that returned nothing must not be treated as proof of either.
 *
 * Eastern Time is the authority for every schedule check.
 */

import { shiftCoversNow } from './sceneStaffResolver.js';

/**
 * The established professional designation. A Judge is a person whose recorded position at
 * this courthouse is Judge. General employment, presence, account ownership or roster
 * membership never makes someone a Judge, and no other title is treated as equivalent.
 */
const JUDGE_DESIGNATION = /\bjudge\b/i;

/**
 * A real character record id. Some employment assignments store a placeholder reference
 * instead (a local NPC label with no character record behind it). Those can hold a position
 * but cannot be resolved as a participant, so they are never returned here — and they are
 * never treated as evidence that no employee exists.
 */
export function isCharacterRecordId(id) {
  return typeof id === 'string' && /^[0-9a-f]{24}$/i.test(id);
}

const eastern = (now) => new Date(now.toLocaleString('en-US', { timeZone: 'America/New_York' }));

/**
 * Whether a recorded schedule says this moment is working time.
 * 'on_duty' | 'off_duty' | 'unknown' — an incomplete record states nothing.
 */
function scheduleAvailability(shift, now) {
  if (!shift || !shift.start || !shift.end) return 'unknown';
  if (!Array.isArray(shift.days) || shift.days.length === 0) return 'unknown';
  return shiftCoversNow(shift, eastern(now)) ? 'on_duty' : 'off_duty';
}

/**
 * Presence states that mean a person is not available to work a shift. Read from their own
 * record — the established authority — never inferred from a missing field.
 */
const UNAVAILABLE_PRESENCE = new Set([
  'hospitalized', 'incarcerated', 'deceased', 'confined', 'house_arrest', 'passed_out',
]);

export function personUnavailable(person) {
  if (!person) return false;
  if (person.life_status === 'deceased') return true;
  if (['deleted', 'soft_deleted', 'merged', 'moved_away'].includes(person.status)) return true;
  if (person.is_jailed === true) return true;
  if (person.vacation_mode === true) return true;
  return UNAVAILABLE_PRESENCE.has(person.resolved_presence_status);
}

/**
 * Everyone this place actually employs, with the position recorded for them and their
 * working status. The originating account of an employee is never a condition.
 *
 * @param location    the LocationReference being visited
 * @param peopleById  the place's own people, resolved by id (identity + presence authority)
 * @param now         the moment to evaluate (Eastern); defaults to right now
 */
export function courthouseStaff(location, peopleById = {}, now = new Date()) {
  if (!location?.id) return [];
  const titles = location.worker_job_titles || {};
  const shifts = location.worker_shifts || {};
  const ids = new Set();
  (location.worker_character_ids || []).forEach((id) => ids.add(id));
  (location.workplaces || []).forEach((w) => (w.worker_character_ids || []).forEach((id) => ids.add(id)));

  return [...ids].filter(isCharacterRecordId).map((id) => {
    const person = peopleById[id] || null;

    // 1. The shift recorded on this place's employment assignment.
    let availability = scheduleAvailability(shifts[id], now);
    // 2. Otherwise the character's own established work schedule.
    if (availability === 'unknown' && person) {
      availability = scheduleAvailability({
        start: person.work_start_time,
        end: person.work_end_time,
        days: person.work_days,
      }, now);
    }
    // 3. Authoritative presence at work in this place right now.
    const atWorkHere = !!person
      && person.resolved_presence_status === 'at_work'
      && person.resolved_current_location_id === location.id;
    if (atWorkHere) availability = 'on_duty';

    const available = !personUnavailable(person);
    return {
      id,
      position: titles[id] || '',
      availability,
      on_duty: available && availability === 'on_duty',
      available,
    };
  });
}

/**
 * The professionally designated Judges this courthouse employs, available ones first.
 * This is the only source of Judge candidates: a courthouse Official is not a Judge.
 */
export function judges(location, peopleById = {}, now = new Date()) {
  return courthouseStaff(location, peopleById, now)
    .filter((staff) => JUDGE_DESIGNATION.test(staff.position))
    .sort((a, b) => Number(b.on_duty) - Number(a.on_duty));
}

/**
 * The Judge this courthouse has assigned and who can hear a case now, or null.
 *
 * A Judge whose recorded schedule has ended is off duty, so the courtroom's existing
 * temporary personnel covers the role. A Judge whose availability is not stated by any
 * established record is NOT treated as off duty — missing information never removes a
 * legitimately assigned Judge.
 */
export function assignedJudge(location, peopleById = {}, now = new Date()) {
  const available = judges(location, peopleById, now).filter((staff) => staff.available);
  return available.find((staff) => staff.on_duty)
    || available.find((staff) => staff.availability === 'unknown')
    || null;
}