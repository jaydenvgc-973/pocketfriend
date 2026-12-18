import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

/**
 * recordImplementationRecord
 *
 * Records what the Development Engine actually changed, claimed and verified, so a later
 * investigation can examine implementation history instead of relying on a completion claim.
 *
 * PROSPECTIVE ONLY. Nothing is reconstructed or back-filled here: the record is written from an
 * event that is happening now, by the party that observed it. An absent history stays absent and
 * is reported as absent.
 */
const RECORD_TYPES = ['implementation', 'repair', 'completion_report', 'regression', 'imposed_restriction', 'conflicting_rule', 'verification'];
const REPORTED = ['reported_complete', 'reported_fixed', 'partial', 'failed', 'unknown'];
const VERIFIED = ['verified_restored', 'verified_still_failing', 'partially_verified', 'unverified', 'contradicted'];

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(() => null);
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (user.role !== 'admin') {
      return Response.json({ error: 'Only an administrator may record implementation history.' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const recordType = String(body.record_type || '').trim();
    const title = String(body.title || '').trim();

    if (!RECORD_TYPES.includes(recordType)) {
      return Response.json({ error: 'record_type must be one of: ' + RECORD_TYPES.join(', ') }, { status: 400 });
    }
    if (!title) return Response.json({ error: 'title is required' }, { status: 400 });

    const reported = body.reported_status && REPORTED.includes(body.reported_status) ? body.reported_status : 'unknown';
    // Default is unverified: a record never claims a verified outcome on its own.
    const verified = body.verified_status && VERIFIED.includes(body.verified_status) ? body.verified_status : 'unverified';

    const created = await base44.entities.ImplementationRecord.create({
      record_type: recordType,
      title,
      description: String(body.description || ''),
      affected_functionality: String(body.affected_functionality || ''),
      affected_systems: Array.isArray(body.affected_systems) ? body.affected_systems : [],
      affected_function_names: Array.isArray(body.affected_function_names) ? body.affected_function_names : [],
      reported_status: reported,
      verified_status: verified,
      evidence: String(body.evidence || ''),
      verification_method: String(body.verification_method || ''),
      recorded_by: user.email,
      recorded_at: new Date().toISOString(),
      owner_email: String(body.owner_email || ''),
      related_investigation_id: String(body.related_investigation_id || ''),
      source: 'recordImplementationRecord',
    });

    return Response.json({ success: true, record: created });
  } catch (error) {
    console.error('[recordImplementationRecord] ' + (error && error.message));
    return Response.json({ success: false, error: (error && error.message) || String(error) }, { status: 500 });
  }
});