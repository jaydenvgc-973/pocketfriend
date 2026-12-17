import { createClientFromRequest } from 'npm:@base44/sdk@0.8.59';

/**
 * repairSchoolEnrollmentRoster
 *
 * The institution's Students section reads its own roster row for each student. When an
 * enrollment was completed through a path that wrote the student's own record but not the
 * roster row, the institution showed an empty course, empty dates and "No classes
 * scheduled" while the information existed on the student's own enrollment.
 *
 * This copies that already-submitted information onto the roster row it belongs to. It
 * never invents a value, never overwrites a value the roster already holds, and never
 * requires the student to withdraw and re-enroll. Only the student's own record for THIS
 * institution is read.
 */
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (user.role !== 'admin') return Response.json({ error: 'Forbidden' }, { status: 403 });

    const db = base44.asServiceRole.entities;
    const schools = await db.LocationReference.filter({ category: 'education' }, null, 200).catch(() => []);
    const alsoSchools = await db.LocationReference.filter({ category: 'school' }, null, 200).catch(() => []);
    const all = [...schools, ...alsoSchools];

    const hasDays = (e) => Array.isArray(e?.academic_schedule)
      && e.academic_schedule.some((d) => d && d.start_time && d.end_time);

    const report = [];

    for (const school of all) {
      const roster = Array.isArray(school.enrolled_students) ? school.enrolled_students : [];
      if (roster.length === 0) continue;

      let changed = false;
      const next = [];
      for (const row of roster) {
        if (!row?.character_id) { next.push(row); continue; }
        const character = (await db.Character.filter({ id: row.character_id }, null, 1).catch(() => []))[0];
        if (!character) { next.push(row); continue; }

        const entries = Array.isArray(character.education_enrollments) ? character.education_enrollments : [];
        const forSchool = entries.filter((e) => !!e
          && (e.location_id === school.id || e.in_person_location_id === school.id));
        const active = forSchool.find((e) => e.status === 'active');
        const withDays = forSchool.find(hasDays);
        const source = (active && hasDays(active)) ? active : (withDays || active || forSchool[0] || null);

        const completed = (Array.isArray(character.completed_education) ? character.completed_education : [])
          .filter((e) => !!e && (e.location_id === school.id || e.location_name === school.name));

        const courseName = row.course_name || source?.course_name || completed[0]?.course_name || null;
        const startDate = row.start_date || source?.start_date || completed[0]?.start_date || null;
        const endDate = row.end_date || source?.end_date || completed[0]?.completion_date || null;
        const schedule = hasDays(row) ? row.academic_schedule : (hasDays(source) ? source.academic_schedule : null);
        const livesOnCampus = row.lives_on_campus === true || source?.lives_on_campus === true;
        const unitId = row.residential_unit_id || source?.residential_unit_id || null;

        const patched = {
          ...row,
          ...(courseName && !row.course_name ? { course_name: courseName } : {}),
          ...(startDate && !row.start_date ? { start_date: startDate } : {}),
          ...(endDate && !row.end_date ? { end_date: endDate } : {}),
          ...(schedule && !hasDays(row) ? { academic_schedule: schedule } : {}),
          ...(livesOnCampus && row.lives_on_campus !== true ? { lives_on_campus: true } : {}),
          ...(unitId && !row.residential_unit_id ? { residential_unit_id: unitId } : {}),
          ...(character.owner_email && !row.owner_email ? { owner_email: character.owner_email } : {}),
        };

        if (JSON.stringify(patched) !== JSON.stringify(row)) {
          changed = true;
          report.push({
            school: school.name,
            student: row.character_name || character.name,
            filled: Object.keys(patched).filter((k) => JSON.stringify(patched[k]) !== JSON.stringify(row[k])),
          });
        }
        next.push(patched);
      }

      if (changed) await db.LocationReference.update(school.id, { enrolled_students: next });
    }

    return Response.json({ success: true, schools_checked: all.length, rows_updated: report.length, report });
  } catch (error) {
    console.error('[repairSchoolEnrollmentRoster]', error.message);
    return Response.json({ error: error.message }, { status: 500 });
  }
});