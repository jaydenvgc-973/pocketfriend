/**
 * schoolAuthority — who is a student, and when they are actually in class.
 *
 * Extracted verbatim from the presence authority so the file stays maintainable. These are
 * pure functions over the character and the location map: no network, no state, and the same
 * enrollment-log, individual-schedule and operating-hours rules as before.
 *
 * A home or workplace named as an education location makes nobody a student, and a
 * university's residential units never turn its classrooms into somewhere to sleep.
 */

function _toMinutesSchool(timeStr) {
  if (!timeStr) return null;
  const [h, m] = timeStr.split(':').map(Number);
  return h * 60 + (m || 0);
}

function _isInWindowSchool(nowMin, startMin, endMin) {
  if (startMin == null || endMin == null) return false;
  if (startMin <= endMin) return nowMin >= startMin && nowMin < endMin;
  return nowMin >= startMin || nowMin < endMin;
}

// ── SCHOOL SCHEDULE — TIME-BOUND (mirrors the work schedule pattern) ──────
// at_school resolves only inside the character's real school hours (enrollment times,
// then the school's operating hours), and only when that school's own enrollment log
// lists them. A home or workplace named as an education location makes nobody a student.
export function hasVerifiedSchoolEnrollment(character, locationMap) {
  if (!character || character.student_status !== 'enrolled' || !character.education_location_id) return false;
  const school = locationMap?.[character.education_location_id] || null;
  const isSchool = !!school && (school.category === 'school' || school.category === 'education' || !!school.school_type);
  if (!isSchool) return false;
  // The school's own student log is the authority when it keeps one. A character it does
  // not list is an employee, a resident with an undeclared major, or a visitor — never a
  // student. Employment at a school does not enroll anybody.
  const log = Array.isArray(school.enrolled_students) ? school.enrolled_students : [];
  if (log.length === 0) return true;
  return log.some((s) => s && s.character_id === character.id);
}

// A college or university keeps an individual academic schedule per enrollment: each
// student's own class days and hours on their enrollment record in the school's student
// log. Those hours are the student's academic obligation — the institution's operating
// hours are never substituted for them.
const INDIVIDUAL_SCHEDULE_SCHOOL_TYPES = ['college', 'university'];

function usesIndividualAcademicSchedule(schoolLoc) {
  if (!schoolLoc) return false;
  // The location's existing venue types are kept in `subtype`; `school_type` is the
  // other existing field the same distinction can be recorded in. Either one qualifies.
  const venueTypes = [
    ...(Array.isArray(schoolLoc.subtype) ? schoolLoc.subtype : []),
    schoolLoc.school_type,
  ].map((t) => String(t || '').toLowerCase());
  return venueTypes.some((t) => INDIVIDUAL_SCHEDULE_SCHOOL_TYPES.includes(t));
}

export function isCharacterOnSchoolSchedule(character, etTime, locationMap) {
  if (!hasVerifiedSchoolEnrollment(character, locationMap)) return false;

  const nowMin = etTime.getHours() * 60 + etTime.getMinutes();
  const dayOfWeek = etTime.getDay();

  // UNIVERSITY / COLLEGE — the student's own enrollment schedule decides, and nothing
  // else may stand in for it. A day the schedule does not list, an empty schedule, or an
  // enrollment with no schedule at all means NO class that day.
  const individualSchoolLoc = locationMap?.[character.education_location_id] || null;
  if (usesIndividualAcademicSchedule(individualSchoolLoc)) {
    const enrollments = Array.isArray(character.education_enrollments) ? character.education_enrollments : [];
    const entry = enrollments.find((e) => e && e.status === 'active'
      && (e.location_id === individualSchoolLoc.id || e.in_person_location_id === individualSchoolLoc.id)) || null;
    if (!entry) return false;
    const schedule = Array.isArray(entry.academic_schedule) ? entry.academic_schedule : [];
    const today = schedule.find((d) => d && d.day_of_week === dayOfWeek && d.start_time && d.end_time);
    if (!today) return false;
    const s = _toMinutesSchool(today.start_time);
    const e = _toMinutesSchool(today.end_time);
    if (s === null || e === null) return false;
    return _isInWindowSchool(nowMin, s, e);
  }

  // PRIORITY 1: Enrollment override times
  if (Array.isArray(character.education_enrollments) && character.education_enrollments.length > 0) {
    const active = character.education_enrollments.find(e => e.status === 'active' && e.start_time && e.end_time);
    if (active) {
      const s = _toMinutesSchool(active.start_time);
      const e = _toMinutesSchool(active.end_time);
      if (s !== null && e !== null) {
        return _isInWindowSchool(nowMin, s, e);
      }
    }
  }

  // PRIORITY 2: School location operating hours
  const schoolLoc = locationMap[character.education_location_id];
  if (schoolLoc && Array.isArray(schoolLoc.operating_hours) && schoolLoc.operating_hours.length > 0) {
    const todayEntries = schoolLoc.operating_hours.filter(h => h.day_of_week != null && h.day_of_week === dayOfWeek);
    const dayAgnosticEntries = schoolLoc.operating_hours.filter(h => h.day_of_week == null);

    if (todayEntries.length > 0) {
      const entry = todayEntries[0];
      return _isInWindowSchool(nowMin, _toMinutesSchool(entry.open_time), _toMinutesSchool(entry.close_time));
    }
    if (dayAgnosticEntries.length > 0) {
      const entry = dayAgnosticEntries[0];
      return _isInWindowSchool(nowMin, _toMinutesSchool(entry.open_time), _toMinutesSchool(entry.close_time));
    }
  }

  // No valid school hours found — the character is NOT at school right now
  return false;
}