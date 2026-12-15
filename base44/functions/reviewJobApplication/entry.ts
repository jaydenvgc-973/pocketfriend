import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

/**
 * reviewJobApplication
 *
 * The owner of the hiring business responds to one application.
 *   accept  → completes the EXISTING employment assignment (roster, title, shift, pay,
 *             the character's own employment fields and income source), then marks the
 *             application accepted. Acceptance never exceeds six employees.
 *   reject  → marks it rejected. No employment assignment is created.
 *
 * Responding twice never creates a second assignment: a decided application is returned
 * as it is.
 */

const MAX_EMPLOYEES = 6;

function employeeIdsFor(location, workplace) {
  if (workplace) return [...new Set((workplace.worker_character_ids || []).filter(Boolean))];
  return [...new Set([
    ...(location.worker_character_ids || []),
    ...Object.keys(location.worker_job_titles || {}),
    ...Object.keys(location.worker_shifts || {}),
  ].filter(Boolean))];
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user?.email) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const { applicationId, decision, approved = {} } = await req.json();
    if (!applicationId) return Response.json({ error: 'applicationId is required' }, { status: 400 });
    if (!['accept', 'reject'].includes(decision)) {
      return Response.json({ error: 'decision must be accept or reject' }, { status: 400 });
    }

    const application = await base44.asServiceRole.entities.JobApplication.get(applicationId);
    if (!application) return Response.json({ error: 'Application not found' }, { status: 404 });

    const isOwner = application.owner_email === user.email;
    if (!isOwner && user.role !== 'admin') {
      return Response.json({ error: 'Only the owner of this business can respond to its applications' }, { status: 403 });
    }

    if (application.status !== 'pending') {
      return Response.json({ success: true, already_decided: true, status: application.status, application });
    }

    const nowIso = new Date().toISOString();

    if (decision === 'reject') {
      const updated = await base44.asServiceRole.entities.JobApplication.update(applicationId, {
        status: 'rejected',
        decision_reason: 'owner_rejected',
        responded_at: nowIso,
        responded_by_email: user.email,
      });
      return Response.json({ success: true, status: 'rejected', application: updated });
    }

    // ── ACCEPT ───────────────────────────────────────────────────────────────
    const location = await base44.asServiceRole.entities.LocationReference.get(application.location_id);
    if (!location) return Response.json({ error: 'Location not found' }, { status: 404 });

    const workplace = application.workplace_id
      ? (location.workplaces || []).find((w) => w.workplace_id === application.workplace_id) || null
      : null;

    const employeeIds = employeeIdsFor(location, workplace);
    if (employeeIds.length >= MAX_EMPLOYEES) {
      return Response.json({
        success: false,
        fully_staffed: true,
        employee_count: employeeIds.length,
        message: 'This location is fully staffed. No more employment applications are being accepted.',
      }, { status: 409 });
    }

    const characterId = application.applicant_character_id;
    const character = (await base44.asServiceRole.entities.Character.filter({ id: characterId }))?.[0] || null;

    const jobTitle = String(approved.job_title || application.position_title || '').trim();
    const days = Array.isArray(approved.days) && approved.days.length > 0 ? approved.days : (application.requested_days || []);
    const startTime = approved.start_time || application.requested_start_time || '';
    const endTime = approved.end_time || application.requested_end_time || '';
    const payType = approved.pay_type || location.worker_pay_type?.[characterId] || 'hourly';
    const payRate = Number.isFinite(Number(approved.pay_rate))
      ? Number(approved.pay_rate)
      : (location.worker_pay_rates?.[characterId] ?? 15);

    // ── The business's own employment records ────────────────────────────────
    const workerIds = [...new Set([...(location.worker_character_ids || []), characterId])];
    const locationPatch = {
      worker_character_ids: workerIds,
      worker_job_titles: jobTitle
        ? { ...(location.worker_job_titles || {}), [characterId]: jobTitle }
        : (location.worker_job_titles || {}),
      worker_shifts: {
        ...(location.worker_shifts || {}),
        [characterId]: { start: startTime, end: endTime, days },
      },
      worker_pay_rates: { ...(location.worker_pay_rates || {}), [characterId]: payRate },
      worker_pay_type: { ...(location.worker_pay_type || {}), [characterId]: payType },
    };

    if (workplace) {
      locationPatch.workplaces = (location.workplaces || []).map((w) => (
        w.workplace_id === workplace.workplace_id
          ? { ...w, worker_character_ids: [...new Set([...(w.worker_character_ids || []), characterId])] }
          : w
      ));
      // Where this employee predominantly works: this workspace's own first room, only
      // when no work zone was already set for them there.
      const zoneKey = `work_zone:${workplace.workplace_id}:${characterId}`;
      const firstZone = (workplace.zone_names || [])[0];
      if (firstZone && !(location.resident_housing_context || {})[zoneKey]) {
        locationPatch.resident_housing_context = {
          ...(location.resident_housing_context || {}),
          [zoneKey]: firstZone,
        };
      }
    }

    await base44.asServiceRole.entities.LocationReference.update(location.id, locationPatch);

    // ── The character's own employment information ───────────────────────────
    const businessName = workplace?.name?.trim() || location.name;
    if (character) {
      const isPrimary = !character.occupation_location_id || character.occupation_location_id === location.id;
      const charPatch = {};
      if (isPrimary) {
        charPatch.occupation_location_id = location.id;
        charPatch.occupation_location_name = businessName;
        charPatch.current_work_location_id = location.id;
        charPatch.work_days = days;
        charPatch.work_start_time = startTime;
        charPatch.work_end_time = endTime;
        if (jobTitle) charPatch.occupation = jobTitle;
      } else {
        const others = Array.isArray(character.additional_occupation_locations) ? character.additional_occupation_locations : [];
        const entry = {
          location_id: location.id,
          location_name: businessName,
          job_title: jobTitle,
          shift_start: startTime,
          shift_end: endTime,
          work_days: days,
        };
        charPatch.additional_occupation_locations = others.some((a) => a?.location_id === location.id)
          ? others.map((a) => (a.location_id === location.id ? { ...a, ...entry } : a))
          : [...others, entry];
      }
      await base44.asServiceRole.entities.Character.update(character.id, charPatch);
    }

    // ── The existing income source ───────────────────────────────────────────
    const financials = await base44.asServiceRole.entities.CharacterFinancial.filter({ character_id: characterId });
    const financial = financials?.[0];
    if (financial) {
      const sources = Array.isArray(financial.income_sources) ? financial.income_sources : [];
      const existingSource = sources.find((s) => s.location_id === location.id);
      const nextSources = existingSource
        ? sources.map((s) => (s.location_id === location.id ? { ...s, pay_type: payType, pay_amount: payRate } : s))
        : [...sources, {
          location_id: location.id,
          location_name: businessName,
          pay_type: payType,
          pay_amount: payRate,
          total_earned: 0,
          last_payment_date: null,
        }];
      const workIds = [...new Set([...(financial.work_location_ids || []), location.id])];
      const workNames = workIds.map((id) => (id === location.id ? businessName
        : (financial.work_location_names || [])[(financial.work_location_ids || []).indexOf(id)] || ''));
      await base44.asServiceRole.entities.CharacterFinancial.update(financial.id, {
        income_sources: nextSources,
        work_location_ids: workIds,
        work_location_names: workNames,
      });
    }

    const updated = await base44.asServiceRole.entities.JobApplication.update(applicationId, {
      status: 'accepted',
      decision_reason: 'owner_accepted',
      responded_at: nowIso,
      responded_by_email: user.email,
      approved_job_title: jobTitle,
      approved_days: days,
      approved_start_time: startTime,
      approved_end_time: endTime,
      approved_pay_rate: payRate,
      approved_pay_type: payType,
      employee_count_at_acceptance: employeeIds.length,
    });

    return Response.json({
      success: true,
      status: 'accepted',
      application: updated,
      employer: businessName,
      employee_count: employeeIds.length + 1,
      message: `${application.applicant_name} now works at ${businessName}${jobTitle ? ` as ${jobTitle}` : ''}.`,
    });
  } catch (error) {
    console.error('[reviewJobApplication]', error?.message);
    return Response.json({ error: error?.message || 'Could not respond to this application.' }, { status: 500 });
  }
});