/**
 * courtStaffSelection.js — the courthouse's own professionals, and who is actually on duty.
 *
 * A courthouse employs a Judge and its court officials. Those are employment assignments on
 * the location record, not case participants: the Judge who hears a case is the person the
 * courthouse hired to judge, resolved from the place's own worker assignments. Nothing is
 * created, assigned or changed here, and this never decides who is a defendant, an attorney,
 * a witness or a juror.
 *
 * Eastern Time is the authority for every shift check.
 */

import { shiftCoversNow } from './sceneStaffResolver.js';

const JUDGE_POSITION = /\b(judge|justice|magistrate)\b/i;

/**
 * A real character record id. Some employment assignments store a placeholder key instead
 * (a local NPC label with no character record behind it); those can hold a position but
 * cannot be selected as a participant, so they are never returned here.
 */
export function isCharacterRecordId(id) {
  return typeof id === 'string' && /^[0-9a-f]{24}$/i.test(id);
}

/**
 * Everyone this place actually employs, with the position recorded for them and whether
 * they are available right now.
 *
 * Availability follows the established working rule: a recorded shift that covers this
 * Eastern-time moment, or authoritative presence at work in this place. A place that
 * records no shift for someone states no restriction, so they are available; a recorded
 * shift that has ended means they are off duty.
 *
 * @param location    the LocationReference being visited
 * @param peopleById  character records by id, when the caller has them (presence authority)
 */
export function courthouseStaff(location, peopleById = {}) {
  if (!location?.id) return [];
  const titles = location.worker_job_titles || {};
  const shifts = location.worker_shifts || {};
  const ids = new Set();
  (location.worker_character_ids || []).forEach((id) => ids.add(id));
  (location.workplaces || []).forEach((w) => (w.worker_character_ids || []).forEach((id) => ids.add(id)));

  return [...ids].filter(isCharacterRecordId).map((id) => {
    const person = peopleById[id] || null;
    const shift = shifts[id];
    const onShift = shift ? shiftCoversNow(shift) : true;
    const atWorkHere = !!person
      && person.resolved_presence_status === 'at_work'
      && person.resolved_current_location_id === location.id;
    return { id, position: titles[id] || '', on_duty: onShift || atWorkHere };
  });
}

/**
 * The Judge this courthouse has assigned and who is available now, or null. A Judge who is
 * off duty is not returned: the courtroom's existing temporary personnel covers the role.
 */
export function assignedJudge(location, peopleById = {}) {
  return courthouseStaff(location, peopleById).find(
    (staff) => JUDGE_POSITION.test(staff.position) && staff.on_duty
  ) || null;
}