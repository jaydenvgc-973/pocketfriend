import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

// ── COMPLETED SCHOOL DAY → THE EXISTING NARRATIVE GENERATOR ──────────────────
// Called only AFTER the school-dismissal release has been committed. The completed
// school day is the trigger; the generator writes the narrative entry that Chat and
// Text display. A failure here cannot affect the dismissal that already happened.
async function generateSchoolEndNarrative(base44, characterId) {
  try {
    const res = await base44.asServiceRole.functions.invoke('generateAutomaticNarrative', {
      characterId,
      trigger: 'school_end',
      narrative_trigger: 'school_end',
      forceGenerate: true,
    });
    const out = res?.data || res;
    if (out?.success !== true) {
      console.error(`[enforceCharacterSchoolSchedule] ${characterId}: school-end narrative FAILED — ${out?.error || out?.reason || 'unknown'}`);
    }
  } catch (err) {
    console.error(`[enforceCharacterSchoolSchedule] ${characterId}: school-end narrative FAILED — ${err.message}`);
  }
}

// ── SCHOOL SCHEDULE RESOLUTION (mirrors src/lib/schoolScheduleResolver.js) ──
function toMinutes(timeStr) {
  if (!timeStr) return null;
  const [h, m] = timeStr.split(':').map(Number);
  return h * 60 + (m || 0);
}

// ── VERIFIED ENROLLMENT ─────────────────────────────────────────────────────
// Enrollment is verified against the school record itself, never assumed from the
// character's fields alone. A home, workplace or business recorded as an "education
// location" is not a school and makes nobody a student. A character who also has a job
// is only a student when the school's own enrollment log lists them — a job with no
// enrollment on that log means their obligation is work, not school.
// Mirrors src/lib/schoolScheduleResolver.js hasVerifiedSchoolEnrollment().
function hasVerifiedEnrollment(character, schoolLoc) {
  if (!character || character.student_status !== 'enrolled') return false;
  if (!schoolLoc) return false;
  const isSchool = schoolLoc.category === 'school' || schoolLoc.category === 'education' || !!schoolLoc.school_type;
  if (!isSchool) return false;
  // The school's own student log is the authority when it keeps one. A character it does
  // not list is an employee, a resident with an undeclared major, or a visitor — never a
  // student. Employment at a school does not enroll anybody.
  const log = Array.isArray(schoolLoc.enrolled_students) ? schoolLoc.enrolled_students : [];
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

function activeEnrollmentEntry(character, schoolLoc) {
  // The student's own enrollment record for THIS school carries the class days/hours.
  const enrollments = Array.isArray(character.education_enrollments) ? character.education_enrollments : [];
  return enrollments.find((e) => e && e.status === 'active'
    && (e.location_id === schoolLoc?.id || e.in_person_location_id === schoolLoc?.id)) || null;
}

function resolveSchoolSchedule(character, dayOfWeek, schoolLoc) {
  if (!hasVerifiedEnrollment(character, schoolLoc)) {
    return { startMin: null, endMin: null, source: 'not_enrolled' };
  }

  // UNIVERSITY / COLLEGE — the student's own enrollment schedule decides, and nothing
  // else may stand in for it. A day the schedule does not list, an empty schedule, or an
  // enrollment with no schedule at all means NO class that day.
  if (usesIndividualAcademicSchedule(schoolLoc)) {
    const entry = activeEnrollmentEntry(character, schoolLoc);
    if (!entry) return { startMin: null, endMin: null, source: 'no_enrollment_record' };
    const schedule = Array.isArray(entry.academic_schedule) ? entry.academic_schedule : [];
    const today = schedule.find((d) => d && d.day_of_week === dayOfWeek && d.start_time && d.end_time);
    if (!today) return { startMin: null, endMin: null, source: 'no_class_scheduled' };
    const dayStart = toMinutes(today.start_time);
    const dayEnd = toMinutes(today.end_time);
    if (dayStart === null || dayEnd === null) {
      return { startMin: null, endMin: null, source: 'no_class_scheduled' };
    }
    return { startMin: dayStart, endMin: dayEnd, source: 'individual_academic_schedule' };
  }

  // PRIORITY 1: Enrollment override times on character
  if (Array.isArray(character.education_enrollments) && character.education_enrollments.length > 0) {
    const active = character.education_enrollments.find(e => e.status === 'active' && e.start_time);
    if (active && active.start_time && active.end_time) {
      const s = toMinutes(active.start_time);
      const e = toMinutes(active.end_time);
      if (s !== null && e !== null) {
        return { startMin: s, endMin: e, source: 'enrollment_override' };
      }
    }
  }

  // PRIORITY 2: School location operating hours
  if (schoolLoc && schoolLoc.operating_hours && Array.isArray(schoolLoc.operating_hours) && schoolLoc.operating_hours.length > 0) {
    const todayEntries = schoolLoc.operating_hours.filter(h => h.day_of_week != null && h.day_of_week === dayOfWeek);
    const dayAgnosticEntries = schoolLoc.operating_hours.filter(h => h.day_of_week == null);

    if (todayEntries.length > 0) {
      const entry = todayEntries[0];
      const s = toMinutes(entry.open_time);
      const e = toMinutes(entry.close_time);
      if (s !== null && e !== null) {
        return { startMin: s, endMin: e, source: 'school_location_hours' };
      }
    }

    if (dayAgnosticEntries.length > 0) {
      const entry = dayAgnosticEntries[0];
      const s = toMinutes(entry.open_time);
      const e = toMinutes(entry.close_time);
      if (s !== null && e !== null) {
        return { startMin: s, endMin: e, source: 'school_location_hours_day_agnostic' };
      }
    }
  }

  return { startMin: null, endMin: null, source: 'school_schedule_unresolved' };
}

function getMinutesUntilNextSchoolStart(startMin, nowMin, dayOfWeek, schoolLoc, academicSchedule = null) {
  if (startMin === null) return null;

  let validDays = null;
  // A university/college student's own schedule supplies both the class days and each
  // day's own start time — never the institution's operating hours.
  let startByDay = null;
  if (Array.isArray(academicSchedule)) {
    const days = academicSchedule.filter(d => d && d.start_time && d.end_time && toMinutes(d.start_time) !== null);
    validDays = days.map(d => d.day_of_week);
    startByDay = {};
    for (const d of days) startByDay[d.day_of_week] = toMinutes(d.start_time);
  } else if (schoolLoc && schoolLoc.operating_hours && Array.isArray(schoolLoc.operating_hours)) {
    const daySpecific = schoolLoc.operating_hours.filter(h => h.day_of_week != null);
    if (daySpecific.length > 0) {
      validDays = daySpecific.map(h => h.day_of_week);
    }
  }

  for (let offset = 0; offset < 8; offset++) {
    const checkDay = (dayOfWeek + offset) % 7;
    if (validDays && !validDays.includes(checkDay)) continue;

    const dayStart = startByDay && startByDay[checkDay] != null ? startByDay[checkDay] : startMin;

    if (offset === 0) {
      if (dayStart <= nowMin) continue;
      return dayStart - nowMin;
    } else {
      return (1440 - nowMin) + ((offset - 1) * 1440) + dayStart;
    }
  }
  return null;
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const body = await req.json().catch(() => ({}));
    const { characterId, character_id, expected_occurrence_time, event } = body;
    const targetCharId = characterId || character_id || event?.entity_id;

    // Eastern Time
    const now = new Date();
    const etStr = now.toLocaleString('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', weekday: 'short', hour12: false
    });
    const wdMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    const etParsed = etStr.match(/(\w+),\s*(\d+)\/(\d+)\/(\d+),?\s*(\d+):(\d+)/);
    const nowMin = (parseInt(etParsed[5]) % 24) * 60 + parseInt(etParsed[6]);
    const dayOfWeek = wdMap[etParsed[1]];

    // ── SINGLE-CHARACTER MODE ──
    if (targetCharId) {
      const chars = await base44.asServiceRole.entities.Character.filter({ id: targetCharId }, null, 1);
      const char = chars?.[0];
      if (!char) return Response.json({ error: 'Character not found' }, { status: 404 });

      // Vacation Mode — temporary exemption from school attendance. Existing
      // school schedule and enrollment records remain intact; only enforcement
      // is skipped. The character remains free to travel and participate
      // normally. Switching Vacation Mode OFF resumes normal enforcement.
      if (char.vacation_mode === true) {
        return Response.json({ updated: false, reason: 'vacation_mode_active', next_execution_time: null });
      }
      // Incarcerated or confined — custody outranks the school schedule.
      if (char.is_jailed === true || char.house_arrest_active === true
        || ['incarcerated', 'house_arrest', 'confined'].includes(char.resolved_presence_status)) {
        return Response.json({ updated: false, reason: 'in_custody', next_execution_time: null });
      }

      if (char.student_status !== 'enrolled') {
        return Response.json({ updated: false, reason: 'not_enrolled', next_execution_time: null });
      }

      const schoolLocId = char.education_location_id || char.current_school_location_id;
      let schoolLoc = null;
      if (schoolLocId) {
        const locs = await base44.asServiceRole.entities.LocationReference.filter({ id: schoolLocId }, null, 1);
        schoolLoc = locs?.[0] || null;
      }

      if (!hasVerifiedEnrollment(char, schoolLoc)) {
        return Response.json({ updated: false, reason: 'not_enrolled', next_execution_time: null });
      }

      // A university/college student's own enrollment schedule — its days are the only
      // days with class, and each day keeps its own hours.
      const individualEntry = usesIndividualAcademicSchedule(schoolLoc)
        ? activeEnrollmentEntry(char, schoolLoc)
        : null;
      const individualSchedule = individualEntry && Array.isArray(individualEntry.academic_schedule)
        ? individualEntry.academic_schedule
        : null;

      const schedule = resolveSchoolSchedule(char, dayOfWeek, schoolLoc);
      if (schedule.startMin === null) {
        // No class today is not an obligation. A student whose schedule has other days is
        // still scheduled for their next real class; nobody is sent to campus otherwise.
        if (individualSchedule) {
          const firstStart = individualSchedule
            .map(d => (d && d.start_time ? toMinutes(d.start_time) : null))
            .filter(v => v !== null)
            .sort((a, b) => a - b)[0];
          const nextStart = firstStart === undefined
            ? null
            : getMinutesUntilNextSchoolStart(firstStart, nowMin, dayOfWeek, schoolLoc, individualSchedule);
          return Response.json({
            updated: false,
            reason: 'no_class_scheduled',
            next_execution_time: nextStart !== null ? new Date(now.getTime() + nextStart * 60000).toISOString() : null,
          });
        }
        return Response.json({ updated: false, reason: 'school_schedule_unresolved', next_execution_time: null });
      }

      // Check day-of-week validity — from the student's own class days when the school
      // keeps individual academic schedules, otherwise from the school's operating hours.
      let isValidDay = true;
      if (individualSchedule) {
        isValidDay = schedule.source === 'individual_academic_schedule';
      } else if (schoolLoc && schoolLoc.operating_hours && Array.isArray(schoolLoc.operating_hours)) {
        const daySpecific = schoolLoc.operating_hours.filter(h => h.day_of_week != null);
        if (daySpecific.length > 0) {
          isValidDay = daySpecific.some(h => h.day_of_week === dayOfWeek);
        }
      }

      const isSchoolInSession = isValidDay && nowMin >= schedule.startMin && nowMin < schedule.endMin;
      const isAtSchool = char.resolved_presence_status === 'at_school';

      // Compute next execution time BEFORE transition (for stale-occurrence validation)
      let nextExecutionTime = null;
      if (isSchoolInSession && schedule.endMin !== null) {
        let minsToEnd = schedule.endMin - nowMin;
        if (minsToEnd <= 0) minsToEnd += 1440;
        nextExecutionTime = new Date(now.getTime() + minsToEnd * 60 * 1000).toISOString();
      } else if (schedule.startMin !== null) {
        const minsToStart = getMinutesUntilNextSchoolStart(schedule.startMin, nowMin, dayOfWeek, schoolLoc, individualSchedule);
        if (minsToStart !== null) {
          nextExecutionTime = new Date(now.getTime() + minsToStart * 60 * 1000).toISOString();
        }
      }

      // ── STALE-OCCURRENCE VALIDATION ──────────────────────────────────────
      // When a Workflow instance supplies an expected_occurrence_time, verify it is
      // still valid under the current authoritative school schedule BEFORE committing
      // any transition. This prevents stale Workflow instances from executing after a
      // schedule change. The validation converts the expected occurrence to Eastern
      // Time and checks whether the current school schedule has a boundary (start or
      // end) at that exact ET time on that day.
      if (expected_occurrence_time) {
        const _expectedDate = new Date(expected_occurrence_time);
        const _expEtStr = _expectedDate.toLocaleString('en-US', {
          timeZone: 'America/New_York',
          year: 'numeric', month: '2-digit', day: '2-digit',
          hour: '2-digit', minute: '2-digit', weekday: 'short', hour12: false
        });
        const _expWdMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
        const _expParsed = _expEtStr.match(/(\w+),\s*(\d+)\/(\d+)\/(\d+),?\s*(\d+):(\d+)/);
        const _expMin = (parseInt(_expParsed[5]) % 24) * 60 + parseInt(_expParsed[6]);
        const _expDay = _expWdMap[_expParsed[1]];
        const _expSchedule = resolveSchoolSchedule(char, _expDay, schoolLoc);
        if (_expSchedule.startMin === null) {
          return Response.json({ updated: false, reason: 'stale_occurrence_superseded', expected_occurrence_time, next_execution_time: null });
        }
        let _expIsValidDay = true;
        if (individualSchedule) {
          _expIsValidDay = _expSchedule.source === 'individual_academic_schedule';
        } else if (schoolLoc && schoolLoc.operating_hours && Array.isArray(schoolLoc.operating_hours)) {
          const _daySpecific = schoolLoc.operating_hours.filter(h => h.day_of_week != null);
          if (_daySpecific.length > 0) {
            _expIsValidDay = _daySpecific.some(h => h.day_of_week === _expDay);
          }
        }
        if (!((_expSchedule.startMin === _expMin || _expSchedule.endMin === _expMin) && _expIsValidDay)) {
          return Response.json({ updated: false, reason: 'stale_occurrence_superseded', expected_occurrence_time, next_execution_time: null });
        }
      }

      let updated = false;
      let routeResult = null;

      if (isSchoolInSession && !isAtSchool) {
        // Route to school through the canonical writer
        try {
          const invokeRes = await base44.asServiceRole.functions.invoke('enforceCharacterLocationPresence', {
            character_id: targetCharId,
            owner_email: char.owner_email,
            requested_presence_status: 'at_school',
            requested_location_id: schoolLocId,
            requested_source_reason: 'school_schedule',
            requested_authority: 'enforceCharacterSchoolSchedule',
            requested_timestamp: now.toISOString(),
          });
          routeResult = invokeRes?.data || invokeRes;
          updated = routeResult?.disposition === 'accepted' || routeResult?.disposition === 'redirected' || routeResult?.disposition === 'modified';
          // Required school attendance is an authorized interruption. The authority has
          // committed the wake (last_wake_time, sleep lock released); the ended sleep
          // cycle and the wake itself are recorded here, at the actual time of waking,
          // exactly as the work-shift wake already is.
          if (updated && (char.resolved_presence_status === 'sleeping' || char.resolved_presence_status === 'napping')) {
            const _sleepingStatus = char.resolved_presence_status;
            try {
              await base44.asServiceRole.entities.SleepTransition.create({
                character_id: targetCharId, character_name: char.name, owner_email: char.owner_email,
                transition_type: _sleepingStatus === 'napping' ? 'nap_end' : 'sleep_end',
                from_status: _sleepingStatus, to_status: 'at_school',
                authority: 'school_schedule_wake', reason: 'School attendance began — woke for school.',
                timestamp: now.toISOString(),
                state_start_ref: _sleepingStatus === 'napping' ? (char.last_nap_time || null) : (char.last_sleep_start || null),
              });
              await base44.asServiceRole.entities.LifeEvent.create({
                character_id: targetCharId, character_name: char.name,
                event_type: 'routine_positive_event', valence: 'neutral', severity: 'minor',
                title: 'Woke up for school',
                description: `${char.name} woke up for school.`,
                emotional_impact: 'groggy, focused',
                triggered_by: 'life_simulation',
                timestamp: now.toISOString(),
                context_tags: ['sleep_end', 'woke_up', 'school_schedule'],
              });
            } catch (_wakeProofError) { /* non-reverting — the attendance itself is committed */ }
          }
        } catch (invokeErr) {
          return Response.json({ updated: false, reason: 'authority_invoke_failed', error: invokeErr.message, next_execution_time: null });
        }
      } else if (!isSchoolInSession && isAtSchool) {
        // School ended — route home through the canonical writer
        const homeLocId = char.current_home_location_id;
        if (homeLocId) {
          try {
            const invokeRes = await base44.asServiceRole.functions.invoke('enforceCharacterLocationPresence', {
              character_id: targetCharId,
              owner_email: char.owner_email,
              requested_presence_status: 'home',
              requested_location_id: homeLocId,
              requested_source_reason: 'school_end',
              requested_authority: 'enforceCharacterSchoolSchedule',
              requested_timestamp: now.toISOString(),
            });
            routeResult = invokeRes?.data || invokeRes;
            updated = routeResult?.disposition === 'accepted' || routeResult?.disposition === 'redirected';
          } catch (invokeErr) {
            return Response.json({ updated: false, reason: 'authority_invoke_failed', error: invokeErr.message, next_execution_time: null });
          }
          // The dismissal above is committed. The requested school-end narrative is
          // generated from that same completed event, after it, and cannot affect it.
          if (updated) await generateSchoolEndNarrative(base44, targetCharId);
        }
      }

      return Response.json({
        updated,
        reason: updated
          ? (isSchoolInSession ? 'Routed to school (via authority)' : 'Routed home from school (via authority)')
          : (isSchoolInSession ? 'School in session' : 'School not in session'),
        schedule_source: schedule.source,
        disposition: routeResult?.disposition || null,
        next_execution_time: nextExecutionTime,
      });
    }

    // ── GLOBAL MODE (batch) ──
    const allChars = await base44.asServiceRole.entities.Character.filter({
      character_type: 'active_created_character',
      status: 'active',
      student_status: 'enrolled'
    });

    const results = [];
    for (const char of allChars) {
      // Vacation Mode — skip school enforcement for this character. Existing
      // enrollment and schedule remain intact; only enforcement is skipped.
      if (char.vacation_mode === true) continue;
      // Incarcerated or confined — custody outranks the school schedule.
      if (char.is_jailed === true || char.house_arrest_active === true
        || ['incarcerated', 'house_arrest', 'confined'].includes(char.resolved_presence_status)) continue;
      const schoolLocId = char.education_location_id || char.current_school_location_id;
      let schoolLoc = null;
      if (schoolLocId) {
        const locs = await base44.asServiceRole.entities.LocationReference.filter({ id: schoolLocId }, null, 1);
        schoolLoc = locs?.[0] || null;
      }

      const individualEntry = usesIndividualAcademicSchedule(schoolLoc)
        ? activeEnrollmentEntry(char, schoolLoc)
        : null;
      const individualSchedule = individualEntry && Array.isArray(individualEntry.academic_schedule)
        ? individualEntry.academic_schedule
        : null;

      const schedule = resolveSchoolSchedule(char, dayOfWeek, schoolLoc);
      if (schedule.startMin === null) continue;

      let isValidDay = true;
      if (individualSchedule) {
        isValidDay = schedule.source === 'individual_academic_schedule';
      } else if (schoolLoc && schoolLoc.operating_hours && Array.isArray(schoolLoc.operating_hours)) {
        const daySpecific = schoolLoc.operating_hours.filter(h => h.day_of_week != null);
        if (daySpecific.length > 0) {
          isValidDay = daySpecific.some(h => h.day_of_week === dayOfWeek);
        }
      }

      const isSchoolInSession = isValidDay && nowMin >= schedule.startMin && nowMin < schedule.endMin;

      let nextExecutionTime = null;
      if (isSchoolInSession && schedule.endMin !== null) {
        let minsToEnd = schedule.endMin - nowMin;
        if (minsToEnd <= 0) minsToEnd += 1440;
        nextExecutionTime = new Date(now.getTime() + minsToEnd * 60 * 1000).toISOString();
      } else if (schedule.startMin !== null) {
        const minsToStart = getMinutesUntilNextSchoolStart(schedule.startMin, nowMin, dayOfWeek, schoolLoc, individualSchedule);
        if (minsToStart !== null) {
          nextExecutionTime = new Date(now.getTime() + minsToStart * 60 * 1000).toISOString();
        }
      }

      results.push({
        character_id: char.id,
        character_name: char.name,
        at_school: isSchoolInSession,
        schedule_source: schedule.source,
        next_execution_time: nextExecutionTime,
      });
    }

    return Response.json({
      summary: `Processed ${results.length} enrolled students`,
      results,
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});