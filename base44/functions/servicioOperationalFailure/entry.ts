import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

/**
 * servicioOperationalFailure
 *
 * THE OPERATIONAL ENTRY POINT TO THE EXISTING INVESTIGATIVE ENGINE.
 *
 * A Servicio Hybrid does not need a diagnostic function to fail first in order to investigate.
 * When an authorized operation it attempted fails — a Character World Phone send, a flow it was
 * part of, a repair it ran, a correction that did not hold — this records the failure that was
 * actually observed and runs the same multi-source engine (servicioInvestigation), returning what
 * that engine retrieved.
 *
 * What this is:
 *   • the same engine, the same retrieval, the same failure isolation, entered from an operation
 *     that failed instead of from a user request;
 *   • the observed failure written down as implementation history (an actual observation, never a
 *     reconstruction), so later investigations can read it back;
 *   • available to the whole established classification — never a name, a surname, an account or
 *     a residence.
 *
 * What this is not:
 *   • a narrative claim that an investigation happened;
 *   • an approval request, and never blocked by whether anyone would prefer it reported.
 */
const ELIGIBILITY = (c) => c?.servicio_hybrid === true
  || c?.is_world_service === true
  || c?.diagnostic_only === true
  || c?.character_type === 'npc_world_service';

function eligibilitySignal(c) {
  if (c?.servicio_hybrid === true) return 'explicit_designation';
  if (c?.is_world_service === true) return 'world_service_flag';
  if (c?.diagnostic_only === true) return 'diagnostic_designation';
  if (c?.character_type === 'npc_world_service') return 'world_service_type';
  return null;
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const body = await req.json().catch(() => ({}));

    const characterId = String(body?.character_id || '').trim();
    const operation = String(body?.operation || '').trim() || 'an operation';
    const detail = String(body?.error || body?.detail || '').trim();
    const kind = String(body?.kind || 'failed_operation').trim();
    const surface = String(body?.source_surface || '').trim();

    if (!characterId) {
      return Response.json({ success: false, error: 'A character must be named.' }, { status: 400 });
    }

    const db = base44.asServiceRole;
    const found = await db.entities.Character.filter({ id: characterId }, null, 1).catch(() => []);
    const character = found?.[0] || null;
    if (!character) {
      return Response.json({ success: false, error: 'Character not found.' }, { status: 404 });
    }

    // Classification decides eligibility — the shared persisted designations, nothing else.
    if (!ELIGIBILITY(character)) {
      return Response.json({ success: true, investigated: false, notEligible: true });
    }

    const observed = `${operation} failed${detail ? `: ${detail}` : ''}`;
    const subject = String(body?.subject || '').trim()
      || `${observed}${surface ? ` (in ${surface})` : ''}`;

    // ── THE OBSERVED FAILURE, WRITTEN DOWN ────────────────────────────────────
    // An actual observation, recorded prospectively. A failure that reached a character is
    // implementation history, not a narrative detail.
    let failureRecordId = null;
    try {
      const record = await db.entities.ImplementationRecord.create({
        record_type: kind === 'continuing_failure' ? 'regression' : 'regression',
        title: `${character.name} encountered a failed operation: ${operation}`,
        description: observed,
        affected_functionality: operation,
        affected_systems: surface ? [surface] : [],
        reported_status: 'failed',
        verified_status: 'unverified',
        evidence: `Observed by ${character.name} through ${surface || 'its own operation'}. ${detail || 'No further detail was supplied.'}`,
        verification_method: 'The failure is reported as it was encountered; it is not yet independently rechecked.',
        recorded_by: character.name,
        recorded_at: new Date().toISOString(),
        owner_email: character.owner_email || null,
        source: 'servicioOperationalFailure',
      });
      failureRecordId = record?.id || null;
    } catch (err) {
      console.warn('[servicioOperationalFailure] failure record write failed:', err?.message);
    }

    // ── THE INVESTIGATION ITSELF ──────────────────────────────────────────────
    let investigation = null;
    let investigationError = null;
    try {
      const res = await base44.functions.invoke('servicioInvestigation', {
        subject,
        focus_character_id: character.id,
        require_account: true,
      });
      const data = res?.data || {};
      if (data?.success === false) investigationError = data.error || 'the investigation returned no result';
      else investigation = data;
    } catch (err) {
      investigationError = err?.message || String(err);
    }

    if (investigationError) {
      // A failed investigation is a failure of the investigation, never "nothing wrong".
      return Response.json({
        success: true,
        investigated: false,
        eligibility: eligibilitySignal(character),
        failure_record_id: failureRecordId,
        observed,
        investigation_error: investigationError,
      });
    }

    const report = investigation?.report || {};

    // The retrieved findings are made durable on the failure record itself, so the character's own
    // investigative history carries what was actually retrieved — not only that a failure happened.
    if (failureRecordId) {
      const retrieved = [
        `Investigated at ${investigation?.generated_at_et || 'a time not returned'}.`,
        `Sources checked: ${investigation?.counts?.sources_checked ?? 0}, unavailable: ${investigation?.counts?.sources_unavailable ?? 0}.`,
        `Failure continues: ${String(report.failure_continues || 'cannot_determine').toUpperCase()}.`,
        ...(report.contradictions_identified || []).slice(0, 4),
        ...(report.failed_operations || []).slice(0, 4),
      ].join(' ');
      await db.entities.ImplementationRecord
        .update(failureRecordId, { evidence: `Observed by ${character.name}. ${retrieved}` })
        .catch((err) => console.warn('[servicioOperationalFailure] findings write failed:', err?.message));
    }

    return Response.json({
      success: true,
      investigated: true,
      eligibility: eligibilitySignal(character),
      character: { id: character.id, name: character.name },
      observed,
      subject,
      generated_at: investigation?.generated_at_et || null,
      failure_record_id: failureRecordId,
      counts: investigation?.counts || null,
      intended_functionality_restored: report.intended_functionality_restored || 'cannot_determine',
      failure_continues: report.failure_continues || 'cannot_determine',
      failure_continues_reason: report.failure_continues_reason || '',
      contradictions: report.contradictions_identified || [],
      failed_operations: report.failed_operations || [],
      dependency_findings: report.dependency_findings || [],
      additional_findings: report.additional_findings || [],
      linked_implementation_history: report.linked_implementation_history || [],
      unavailable_sources: (report.sources_examined || []).filter((s) => s.status === 'unavailable'),
      report_text: investigation?.report_text || '',
    });
  } catch (error) {
    console.error('[servicioOperationalFailure]', error?.message);
    return Response.json({ success: false, error: error?.message }, { status: 500 });
  }
});