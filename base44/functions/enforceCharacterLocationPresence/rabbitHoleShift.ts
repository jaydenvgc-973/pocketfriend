/**
 * rabbitHoleShift — the one shift rule, and the rabbit-hole job that is running right now.
 *
 * Extracted verbatim from the presence authority so that file stays maintainable. Pure
 * functions over the character and the Eastern clock: no network, no state, and the same
 * Vacation Mode, callout, overnight and day-matching rules as before.
 */

// SHIFT EVALUATION — the one rule for "is this assignment running right now".
// A shift that records no working day records NO day restriction (it applies every day);
// an overnight shift belongs to the day it starts. Every schedule source and every caller
// uses this same rule, so no two pathways can disagree about the same assignment.
export function isOnShiftNow(shift, etTime, fallbackDays = null) {
  if (!shift?.start || !shift?.end) return false;
  const days = (Array.isArray(shift.days) && shift.days.length > 0) ? shift.days
    : (Array.isArray(fallbackDays) && fallbackDays.length > 0 ? fallbackDays : null);
  const today = etTime.getDay();
  const dayMatches = (d) => !days || days.includes(d);
  const nowMin = etTime.getHours() * 60 + etTime.getMinutes();
  const [sh, sm] = String(shift.start).split(':').map(Number);
  const [eh, em] = String(shift.end).split(':').map(Number);
  const startMin = sh * 60 + (sm || 0);
  const endMin = eh * 60 + (em || 0);
  if (endMin < startMin) {
    if (nowMin >= startMin && dayMatches(today)) return true;
    if (nowMin < endMin && dayMatches((today + 6) % 7)) return true;
    return false;
  }
  return dayMatches(today) && nowMin >= startMin && nowMin < endMin;
}

export function findActiveRabbitHoleWorkShift(character, etTime) {
  // Vacation Mode — temporary exemption from work attendance. Existing
  // work schedule and employment records remain intact; only enforcement
  // is skipped. This guard covers the rabbit-hole preservation path in
  // computeResolvedLocation, which bypasses the main work-schedule guard
  // (line 1277) and was the demonstrated Vacation Mode bypass path.
  if (character.vacation_mode === true) return null;
  // Callout check — if the character called out today, no work shift is active
  const todayET = etTime.toISOString().slice(0, 10);
  const hasValidCallout =
    character.work_exception_status === 'called_out' &&
    character.work_exception_date === todayET;
  if (hasValidCallout) return null;

  // Primary rabbit hole job
  const _isPrimaryRH = character.work_details?.is_rabbit_hole === true;
  if (_isPrimaryRH && character.work_start_time && character.work_end_time && Array.isArray(character.work_days)) {
    const shift = { start: character.work_start_time, end: character.work_end_time, days: character.work_days };
    if (isOnShiftNow(shift, etTime)) {
      return character.occupation_location_name || 'Work';
    }
  }
  // Additional rabbit hole jobs
  if (Array.isArray(character.additional_occupation_locations)) {
    for (const entry of character.additional_occupation_locations) {
      if (entry.location_id) continue;
      const isRH = entry.is_rabbit_hole === true;
      if (isRH && entry.shift_start && entry.shift_end) {
        const shift = { start: entry.shift_start, end: entry.shift_end, days: entry.work_days || null };
        if (isOnShiftNow(shift, etTime)) {
          return entry.location_name || 'Work';
        }
      }
    }
  }
  return null;
}