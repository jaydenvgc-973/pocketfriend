/**
 * EDUCATION SCHEDULE ROWS — the student's own class days and hours, read from their
 * enrollment records, formatted the same way a work schedule reads:
 *
 *   Aurelian State University · Tu/We/Th · 9:00am–2:00pm
 *
 * Only schedules actually recorded on an enrollment are ever shown. A student with no
 * academic schedule produces no row — the institution's operating hours are never used
 * in place of a class schedule, and no default hours are invented.
 */
export const EDU_DAY_LABELS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

/** "09:00" → "9:00am". Only stored times are formatted. */
export function formatClassTime(time) {
  if (!time) return null;
  const [h, m] = String(time).split(':').map(Number);
  if (Number.isNaN(h)) return null;
  return `${h % 12 || 12}:${String(m || 0).padStart(2, '0')}${h >= 12 ? 'pm' : 'am'}`;
}

/** Days of one enrollment, grouped by identical class hours. */
function classGroups(schedule) {
  const groups = [];
  for (const day of schedule || []) {
    if (!day || !day.start_time || !day.end_time) continue;
    const key = `${day.start_time}|${day.end_time}`;
    const existing = groups.find((g) => g.key === key);
    if (existing) existing.days.push(day.day_of_week);
    else groups.push({ key, days: [day.day_of_week], start: day.start_time, end: day.end_time });
  }
  return groups;
}

/**
 * Every school this character has a recorded class schedule at.
 * → [{ school, program, schedule }]
 *
 * One line per distinct set of class hours: days that share the same hours stay on one
 * line, and a day with different hours gets its own line.
 */
export function resolveAcademicScheduleRows(character) {
  if (!character) return [];
  const enrollments = (Array.isArray(character.education_enrollments) ? character.education_enrollments : [])
    .filter((e) => e && Array.isArray(e.academic_schedule) && classGroups(e.academic_schedule).length > 0);

  // Group by school: the active enrollment is the authority, and a schedule left on an
  // older record for the same school is only read when the active one records none.
  const bySchool = new Map();
  for (const entry of enrollments) {
    const school = entry.location_name || entry.institution || entry.course_name || 'School';
    const key = entry.location_id || school;
    const current = bySchool.get(key);
    if (!current) bySchool.set(key, { entry, school });
    else if (entry.status === 'active' && current.entry.status !== 'active') {
      bySchool.set(key, { entry, school });
    }
  }

  const rows = [];
  for (const { entry, school } of bySchool.values()) {
    const program = entry.course_name && entry.course_name !== school ? entry.course_name : null;
    for (const group of classGroups(entry.academic_schedule)) {
      const dayLabels = [...new Set(group.days)].sort((a, b) => a - b).map((d) => EDU_DAY_LABELS[d]).join('/');
      rows.push({
        school,
        program,
        schedule: `${dayLabels} · ${formatClassTime(group.start)}–${formatClassTime(group.end)}`,
      });
    }
  }
  return rows;
}