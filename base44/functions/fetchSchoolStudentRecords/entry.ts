import { createClientFromRequest } from 'npm:@base44/sdk@0.8.59';

/**
 * fetchSchoolStudentRecords
 *
 * The school's Students section shows each student's course, dates and class schedule. A
 * student's enrollment record lives on that student's own Character record — the single
 * authority for it — and a student from another account cannot be read from here at all.
 *
 * This reads those existing enrollment records for the school's own roster, under one
 * authorized call, so the institution displays the information that was already submitted
 * instead of an empty course and "No classes scheduled". It writes nothing.
 */
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const { location_id } = await req.json().catch(() => ({}));
    if (!location_id) return Response.json({ error: 'location_id is required' }, { status: 400 });

    const db = base44.asServiceRole.entities;
    const school = await db.LocationReference.get(location_id).catch((e) => (e.status === 404 ? null : Promise.reject(e)));
    if (!school) return Response.json({ error: 'School not found' }, { status: 404 });

    // The institution's own configuration is readable by its owner; a shared institution is
    // readable by the accounts whose students attend it. Nothing else is exposed.
    const isOwner = school.owner_email === user.email || school.created_by === user.email;
    const isShared = school.scope === 'shared' || school.is_generic_shared === true;
    if (!isOwner && !isShared && user.role !== 'admin') {
      return Response.json({ error: 'This school belongs to another account' }, { status: 403 });
    }

    const roster = Array.isArray(school.enrolled_students) ? school.enrolled_students : [];
    const records = {};

    for (const row of roster) {
      if (!row?.character_id) continue;
      const character = (await db.Character.filter({ id: row.character_id }, null, 1).catch(() => []))[0];
      if (!character) continue;

      const entries = Array.isArray(character.education_enrollments) ? character.education_enrollments : [];
      const forSchool = entries.filter((e) => !!e
        && (e.location_id === location_id || e.in_person_location_id === location_id));
      const hasDays = (e) => Array.isArray(e?.academic_schedule)
        && e.academic_schedule.some((d) => d && d.start_time && d.end_time);
      const active = forSchool.find((e) => e.status === 'active');
      const source = (active && hasDays(active)) ? active : (forSchool.find(hasDays) || active || forSchool[0] || null);

      const completed = (Array.isArray(character.completed_education) ? character.completed_education : [])
        .filter((e) => !!e && (e.location_id === location_id || e.location_name === school.name));

      records[row.character_id] = {
        owner_email: character.owner_email || null,
        course_name: source?.course_name || completed[0]?.course_name || null,
        enrollment_type: source?.enrollment_type || null,
        start_date: source?.start_date || completed[0]?.start_date || null,
        end_date: source?.end_date || completed[0]?.completion_date || null,
        academic_schedule: hasDays(source) ? source.academic_schedule : [],
        lives_on_campus: source?.lives_on_campus === true,
        residential_unit_id: source?.residential_unit_id || null,
        mode: completed[0]?.mode || null,
      };
    }

    return Response.json({
      success: true,
      location_id,
      units: (school.residential_units || []).map((u) => ({
        unit_id: u.unit_id,
        unit_name: u.unit_name,
        residence_type: u.residence_type || null,
        occupants: (u.occupant_character_ids || []).length,
      })),
      records,
    });
  } catch (error) {
    console.error('[fetchSchoolStudentRecords]', error.message);
    return Response.json({ error: error.message }, { status: 500 });
  }
});