import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

/**
 * expireJobApplications
 *
 * An employment application left unanswered for one week becomes rejected. This runs on
 * its own schedule, so it works whether or not the owner ever opens the Location page or
 * Scenes. Nothing is created, no one is hired, and an application that was already
 * accepted or rejected is never touched.
 */
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const pending = await base44.asServiceRole.entities.JobApplication.filter({ status: 'pending' });
    const now = Date.now();

    const expired = (pending || []).filter((a) => {
      const deadline = a.expires_at
        ? new Date(a.expires_at).getTime()
        : new Date(a.submitted_at || 0).getTime() + 7 * 86400000;
      return Number.isFinite(deadline) && deadline <= now;
    });

    if (expired.length === 0) {
      return Response.json({ success: true, expired: 0, checked: (pending || []).length });
    }

    await base44.asServiceRole.entities.JobApplication.bulkUpdate(expired.map((a) => ({
      id: a.id,
      status: 'rejected',
      decision_reason: 'expired_after_one_week',
      responded_at: new Date().toISOString(),
    })));

    console.log(`[expireJobApplications] expired=${expired.length} checked=${(pending || []).length}`);
    return Response.json({
      success: true,
      expired: expired.length,
      checked: (pending || []).length,
      characters: expired.map((a) => ({ character: a.applicant_name, business: a.workplace_name || a.location_name })),
    });
  } catch (error) {
    console.error('[expireJobApplications]', error?.message);
    return Response.json({ error: error?.message || 'Could not expire applications.' }, { status: 500 });
  }
});