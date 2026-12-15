import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

/**
 * submitJobApplication
 *
 * A character applies to work at one business or workspace. This creates a PENDING
 * application only — it never adds anyone to a roster, never creates an employment
 * assignment and never changes the character's occupation. The location owner decides.
 *
 * Staffing: six assigned employees is the maximum. A business at or above six accepts no
 * further applications. Employees from every account count, and an employee who is at
 * home, off duty or travelling still counts.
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

    const body = await req.json();
    const {
      characterId,
      locationId,
      workplaceId = null,
      positionTitle = '',
      days = [],
      startTime = '',
      endTime = '',
      note = '',
    } = body;

    if (!characterId || !locationId) {
      return Response.json({ error: 'characterId and locationId are required' }, { status: 400 });
    }

    const charList = await base44.asServiceRole.entities.Character.filter({ id: characterId });
    const character = charList?.[0];
    if (!character) return Response.json({ error: 'Character not found' }, { status: 404 });
    if (character.owner_email !== user.email && character.created_by !== user.email) {
      return Response.json({ error: 'This character does not belong to your account' }, { status: 403 });
    }
    if (character.life_status === 'deceased' || character.status === 'deleted') {
      return Response.json({ error: 'This character cannot apply for work' }, { status: 400 });
    }

    const location = await base44.asServiceRole.entities.LocationReference.get(locationId);
    if (!location) return Response.json({ error: 'Location not found' }, { status: 404 });

    const workplace = workplaceId
      ? (location.workplaces || []).find((w) => w.workplace_id === workplaceId) || null
      : null;
    if (workplaceId && !workplace) {
      return Response.json({ error: 'That workspace does not exist at this location' }, { status: 404 });
    }

    const isOwner = location.owner_email === user.email || location.created_by === user.email;
    const reachable = isOwner || location.scope === 'shared' || location.is_generic_shared === true;
    if (!reachable) {
      return Response.json({ error: 'This business belongs to another account and is not open to applications.' }, { status: 403 });
    }

    const employeeIds = employeeIdsFor(location, workplace);
    if (employeeIds.length >= MAX_EMPLOYEES) {
      return Response.json({
        success: false,
        fully_staffed: true,
        employee_count: employeeIds.length,
        message: 'This location is fully staffed. No more employment applications are being accepted.',
      }, { status: 409 });
    }

    const businessName = workplace?.name?.trim() || location.name;
    const ownerEmail = location.owner_email || location.created_by || user.email;

    // One pending application per character per business — opening the pop-up again never
    // creates a second one.
    const existing = await base44.asServiceRole.entities.JobApplication.filter({
      location_id: locationId,
      workplace_id: workplaceId || '',
      applicant_character_id: characterId,
      status: 'pending',
    });
    if (existing?.length > 0) {
      return Response.json({ success: true, duplicate: true, application: existing[0] });
    }

    const now = new Date();
    const application = await base44.asServiceRole.entities.JobApplication.create({
      owner_email: ownerEmail,
      location_id: locationId,
      location_name: location.name,
      workplace_id: workplaceId || '',
      workplace_name: workplace ? businessName : '',
      applicant_character_id: characterId,
      applicant_name: character.name,
      applicant_avatar_url: character.avatar_url || character.image_avatar_url || '',
      applicant_owner_email: user.email,
      position_title: String(positionTitle || '').trim(),
      requested_days: Array.isArray(days) ? days : [],
      requested_start_time: startTime || '',
      requested_end_time: endTime || '',
      note: String(note || '').trim(),
      status: 'pending',
      submitted_at: now.toISOString(),
      expires_at: new Date(now.getTime() + 7 * 86400000).toISOString(),
    });

    return Response.json({
      success: true,
      application,
      business_name: businessName,
      employee_count: employeeIds.length,
      message: `${character.name} applied to ${businessName}. The owner will review the application.`,
    });
  } catch (error) {
    console.error('[submitJobApplication]', error?.message);
    return Response.json({ error: error?.message || 'Could not submit this application.' }, { status: 500 });
  }
});