// ═══════════════════════════════════════════════════════════════════════════
// SHIFT EVALUATION — the one rule for "is this assignment running right now"
// ═══════════════════════════════════════════════════════════════════════════
//
// Eastern Time is authoritative; every caller passes an etTime whose clock
// components are already Eastern (see the entry function's ET construction).
//
// DAY RULE — one interpretation, used everywhere in the app:
//   A shift that records no working day records NO day restriction, so it applies
//   every day. It is never read as "no working day at all". resolveEmployment,
//   workScheduleUtils.isCharacterOnShift and simulateActiveCharacterNeeds.isOnShift
//   already read it this way; the presence authority previously read the same empty
//   list as a permanent day off, which made a real 8–4 assignment unschedulable —
//   the employee was never woken for work and Start was always refused.
//   A business inside a property is still gated by its own opening days and hours.
//
// OVERNIGHT RULE — a shift may begin on one calendar day and end on the next; the
// start day's day list governs the whole span.

export function isOnShiftNow(shift, etTime, fallbackDays = null) {
  if (!shift?.start || !shift?.end) return false;
  // The shift's own days first, then the character's established work days.
  const days = (Array.isArray(shift.days) && shift.days.length > 0)
    ? shift.days
    : (Array.isArray(fallbackDays) && fallbackDays.length > 0 ? fallbackDays : null);
  const today = etTime.getDay();
  const yesterday = (today + 6) % 7;
  const dayMatches = (d) => !days || days.includes(d);
  const nowMin = etTime.getHours() * 60 + etTime.getMinutes();
  const [sh, sm] = String(shift.start).split(':').map(Number);
  const [eh, em] = String(shift.end).split(':').map(Number);
  const startMin = sh * 60 + (sm || 0);
  const endMin = eh * 60 + (em || 0);
  if (endMin < startMin) {
    if (nowMin >= startMin && dayMatches(today)) return true;
    if (nowMin < endMin && dayMatches(yesterday)) return true;
    return false;
  }
  return dayMatches(today) && nowMin >= startMin && nowMin < endMin;
}

// The character-level schedule (their own established shift fields). Same day rule
// and the same overnight rule as every other schedule source.
export function isCharacterOnWorkSchedule(character, etTime) {
  if (!character?.work_start_time || !character?.work_end_time) return false;
  return isOnShiftNow(
    {
      start: character.work_start_time,
      end: character.work_end_time,
      days: Array.isArray(character.work_days) && character.work_days.length > 0 ? character.work_days : null,
    },
    etTime,
  );
}