import { createClientFromRequest } from 'npm:@base44/sdk@0.8.59';

/**
 * updateSchoolEnrollment
 *
 * One student's enrollment at one school, written where both sides read it: the school's
 * roster row (course, dates, scholarship, tuition, campus residency, class days) and the
 * student's own education_enrollments entry.
 *
 * Why it is server-side: a school shared across accounts belongs to the account that owns
 * it. A student's own account must be able to change that student's enrollment without
 * being allowed to rewrite the school — a direct client update is refused by ownership,
 * which made enrollment from the student's account impossible.
 *
 * Authorization:
 *  - the caller owns the student, or is an admin
 *  - the school is shared (or a designated shared residence), or the caller owns it, or is admin
 */
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const { location_id, character_id, fields = {} } = body || {};
    if (!location_id || !character_id) {
      return Response.json({ error: 'location_id and character_id are required' }, { status: 400 });
    }

    const svc = base44.asServiceRole.entities;
    const [character, school] = await Promise.all([
      svc.Character.get(character_id).catch(() => null),
      svc.LocationReference.get(location_id).catch(() => null),
    ]);
    if (!character) return Response.json({ error: 'Character not found' }, { status: 404 });
    if (!school) return Response.json({ error: 'School not found' }, { status: 404 });

    const isAdmin = user.role === 'admin';
    if (!isAdmin && character.owner_email !== user.email) {
      return Response.json({ error: 'You can only change your own character\'s enrollment' }, { status: 403 });
    }
    const schoolIsShared = school.scope === 'shared' || (school.venue_types || []).includes('shared_residence');
    if (!isAdmin && school.owner_email !== user.email && !schoolIsShared) {
      return Response.json({ error: 'This school belongs to another account' }, { status: 403 });
    }

    const academicSchedule = Array.isArray(fields.academic_schedule) ? fields.academic_schedule : null;

    // 1. The school's own roster row for this student.
    const roster = Array.isArray(school.enrolled_students) ? school.enrolled_students : [];
    if (!roster.some((s) => s && s.character_id === character_id)) {
      return Response.json({ error: 'This character is not enrolled at this school' }, { status: 400 });
    }
    const enrolled_students = roster.map((s) => (s && s.character_id === character_id ? {
      ...s,
      ...(fields.course_name !== undefined ? { course_name: fields.course_name } : {}),
      ...(fields.enroll_date !== undefined ? { enroll_date: fields.enroll_date } : {}),
      ...(fields.start_date !== undefined ? { start_date: fields.start_date } : {}),
      ...(fields.end_date !== undefined ? { end_date: fields.end_date } : {}),
      ...(fields.scholarship_enabled !== undefined ? { scholarship_enabled: !!fields.scholarship_enabled } : {}),
      ...(fields.tuition_amount !== undefined ? { tuition_amount: fields.tuition_amount } : {}),
      ...(fields.lives_on_campus !== undefined ? { lives_on_campus: !!fields.lives_on_campus } : {}),
      // The actual residential space this student lives in, never the institution in place of it.
      ...(fields.residential_unit_id !== undefined
        ? { residential_unit_id: fields.lives_on_campus === false ? null : (fields.residential_unit_id || null) }
        : {}),
      // The school keeps this student's class days as its own record of them, so they stay
      // readable to every account that can see the school — a student's own profile cannot
      // be read from another account.
      ...(academicSchedule ? { academic_schedule: academicSchedule } : {}),
    } : s));

    // 2. Campus residency follows lives_on_campus, and only a residential enrollment moves
    //    anyone into the property. A non-residential student is never a resident.
    const livesOnCampus = enrolled_students
      .find((s) => s && s.character_id === character_id)?.lives_on_campus === true;

    // ── THE ACTUAL RESIDENTIAL SPACE ────────────────────────────────────────────
    // A residential student lives in a specific existing dorm or studio of the institution.
    // The institution is the property, never a substitute for the space the student lives in,
    // and no space is ever created here to complete an assignment.
    const units = Array.isArray(school.residential_units) ? school.residential_units : [];
    const requestedUnitId = fields.residential_unit_id !== undefined ? (fields.residential_unit_id || null) : null;
    const currentUnit = units.find((u) => (u.occupant_character_ids || []).includes(character_id)) || null;
    const chosenUnit = requestedUnitId
      ? (units.find((u) => u.unit_id === requestedUnitId) || null)
      : (livesOnCampus ? currentUnit : null);
    if (requestedUnitId && !chosenUnit) {
      return Response.json({ error: 'That residential space does not exist at this institution' }, { status: 400 });
    }
    const nextUnits = units.map((u) => {
      const has = (u.occupant_character_ids || []).includes(character_id);
      const shouldHave = livesOnCampus && chosenUnit && u.unit_id === chosenUnit.unit_id;
      if (shouldHave && !has) {
        return { ...u, occupant_character_ids: [...(u.occupant_character_ids || []), character_id] };
      }
      if (!shouldHave && has) {
        return { ...u, occupant_character_ids: (u.occupant_character_ids || []).filter((id) => id !== character_id) };
      }
      return u;
    });
    const unitsChanged = JSON.stringify(nextUnits) !== JSON.stringify(units);

    const residents = Array.isArray(school.residents) ? school.residents : [];
    const wasResident = residents.some((r) => r && r.character_id === character_id);
    let nextResidents = residents;
    let residentsChanged = false;
    if (livesOnCampus && !wasResident) {
      nextResidents = [...residents, {
        character_id,
        character_name: character.name,
        moved_in_date: new Date().toISOString(),
      }];
      residentsChanged = true;
    } else if (!livesOnCampus && wasResident) {
      nextResidents = residents.filter((r) => !r || r.character_id !== character_id);
      residentsChanged = true;
    }
    const residentIds = Array.isArray(school.resident_character_ids) ? school.resident_character_ids : [];
    const nextResidentIds = livesOnCampus
      ? (residentIds.includes(character_id) ? residentIds : [...residentIds, character_id])
      : residentIds.filter((id) => id !== character_id);

    await svc.LocationReference.update(location_id, {
      enrolled_students,
      resident_character_ids: nextResidentIds,
      ...(residentsChanged ? { residents: nextResidents } : {}),
      ...(unitsChanged ? { residential_units: nextUnits } : {}),
    });

    // 3. The student's own enrollment entry — the active one, which the roster reads.
    const entries = Array.isArray(character.education_enrollments) ? character.education_enrollments : [];
    const matchesSchool = (e) => !!e && (e.location_id === location_id || e.in_person_location_id === location_id);
    let index = entries.findIndex((e) => matchesSchool(e) && e.status === 'active');
    if (index === -1) index = entries.findIndex(matchesSchool);

    const patch = {
      ...(fields.course_name !== undefined ? { course_name: fields.course_name } : {}),
      ...(fields.enroll_date !== undefined ? { enroll_date: fields.enroll_date } : {}),
      ...(fields.start_date !== undefined ? { start_date: fields.start_date } : {}),
      ...(fields.end_date !== undefined ? { end_date: fields.end_date, completion_date: fields.end_date } : {}),
      ...(fields.scholarship_enabled !== undefined ? { scholarship_enabled: !!fields.scholarship_enabled } : {}),
      ...(fields.tuition_amount !== undefined ? { tuition_amount: fields.tuition_amount } : {}),
      ...(fields.lives_on_campus !== undefined ? { lives_on_campus: !!fields.lives_on_campus } : {}),
      // The same space on the student's own record, so the profile, occupancy, movement and
      // sleeping all read one residence rather than two versions of it.
      ...(fields.residential_unit_id !== undefined || fields.lives_on_campus !== undefined
        ? { residential_unit_id: livesOnCampus ? (requestedUnitId || chosenUnit?.unit_id || null) : null }
        : {}),
      institution: school.name,
      location_name: school.name,
      ...(academicSchedule ? { academic_schedule: academicSchedule } : {}),
      status: 'active',
    };
    const education_enrollments = index === -1
      ? [...entries, { location_id, location_name: school.name, ...patch }]
      : entries.map((e, i) => (i === index ? { ...e, ...patch } : e));

    const characterUpdate = { education_enrollments };
    if (fields.lives_on_campus === true) {
      characterUpdate.current_home_location_id = location_id;
    } else if (fields.lives_on_campus === false && character.current_home_location_id === location_id) {
      characterUpdate.current_home_location_id = null;
    }
    // The profile's education summary and the academic scheduler point at this institution.
    // An established primary institution is never replaced by editing a second enrollment.
    if (!character.education_location_id || character.education_location_id === location_id) {
      characterUpdate.education_location_id = location_id;
      characterUpdate.education_location_name = school.name;
    }
    if (!character.current_school_location_id) {
      characterUpdate.current_school_location_id = location_id;
    }
    if (character.student_status !== 'enrolled') {
      characterUpdate.student_status = 'enrolled';
    }
    await svc.Character.update(character_id, characterUpdate);

    return Response.json({
      success: true,
      enrolled_students,
      residents: nextResidents,
      residents_changed: residentsChanged,
    });
  } catch (error) {
    console.error('[updateSchoolEnrollment]', error.message);
    return Response.json({ error: error.message }, { status: 500 });
  }
});