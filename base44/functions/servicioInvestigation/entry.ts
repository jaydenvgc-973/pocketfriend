import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';
import { runSources } from './sources.ts';
import { buildInvestigationReport } from './report.ts';
import { loadTimeAuthority, stamp, authorityStatement } from './timeAuthority.ts';
import {
  ARCHITECTURE_MAP,
  ESTABLISHED_PRINCIPLES,
  ESTABLISHED_REQUIREMENTS,
  FUNCTION_REGISTRY,
  HISTORICAL_ALLOWANCE_STATUS,
  DEVELOPMENT_ENGINE_NOTE,
} from './architecture.ts';

/**
 * servicioInvestigation
 *
 * THE MULTI-SOURCE INVESTIGATIVE ENGINE.
 *
 * Called by the Servicio Diagnostic tool (vickRunDiagnostic), by the investigation bridge
 * (vickInvestigationBridge), by the scoped investigator (runScopedInvestigation) and by a
 * Servicio Hybrid's own conversation path. It is not a prompt block and not a narrative: it
 * reads records, and it reports what it read.
 *
 * Fault isolation: every source runs independently. A source that throws is reported as
 * unavailable with its error and the remaining sources still return their findings, so a
 * failure in an application component never disables the investigation of that component.
 *
 * Scope: an account-scoped investigation reads that account's characters and the shared
 * systems they depend on. It never grants administrative authority over another account.
 */
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(() => null);

    const body = await req.json().catch(() => ({}));
    const ownerEmail = (user && user.email) || body.ownerEmail || body.owner_email || null;
    const subject = String(body.subject || body.reported_observation || body.query || '').trim();
    const focusCharacterId = body.focus_character_id || body.characterId || body.character_id || null;

    // An account-scoped investigation needs an account. A system-wide review may run without one.
    if (!ownerEmail && body.require_account === true) {
      return Response.json({ success: false, error: 'An account-scoped investigation requires a signed-in account.' }, { status: 401 });
    }

    const db = base44.asServiceRole;
    const shared = {};

    // The authority that governs the records examined, read once and passed to every source and
    // to the report, so no part of the investigation can disagree about which clock it used.
    const authority = await loadTimeAuthority(db, ownerEmail);

    let focusCharacterName = null;
    if (focusCharacterId) {
      const found = await db.entities.Character.filter({ id: focusCharacterId }, null, 1).catch(() => []);
      focusCharacterName = found && found[0] ? found[0].name : null;
    }

    const sources = await runSources({ db, ownerEmail, focusCharacterId, subject, shared, authority });
    const { report, report_text, counts } = buildInvestigationReport({
      subject, sources, ownerEmail, focusCharacterName, authority,
    });

    const unavailable = sources.filter((s) => s.status === 'unavailable');

    return Response.json({
      success: true,
      generated_at_et: stamp(authority),
      time_authority: {
        statement: authorityStatement(authority),
        application: authority.account,
        worlds: authority.world_list,
        read_errors: authority.read_errors,
      },
      owner_email: ownerEmail,
      focus_character_id: focusCharacterId,
      focus_character_name: focusCharacterName,
      subject: subject || null,
      counts,
      sources: sources.map((s) => ({
        id: s.id,
        label: s.label,
        status: s.status,
        findings: s.findings,
        error: s.error || null,
        evidence: s.evidence || {},
      })),
      unavailable_sources: unavailable.map((s) => ({ id: s.id, label: s.label, error: s.error })),
      report,
      report_text,
      // Architectural knowledge the diagnostic tool can compare behaviour against.
      architecture: {
        development_engine: DEVELOPMENT_ENGINE_NOTE,
        principles: ESTABLISHED_PRINCIPLES,
        systems: ARCHITECTURE_MAP,
        functions: FUNCTION_REGISTRY,
        established_requirements: ESTABLISHED_REQUIREMENTS,
        historical_allowance: HISTORICAL_ALLOWANCE_STATUS,
      },
    });
  } catch (error) {
    const nowEt = stamp();
    console.error('[servicioInvestigation] fatal: ' + (error && error.message));
    return Response.json({
      success: false,
      error: (error && error.message) || String(error),
      diagnostic_status: 'failed',
      checked_at_et: nowEt,
      // Even a fatal failure states what could not be examined, rather than returning silence.
      unavailable_sources: [{ id: 'all', label: 'Every source', error: (error && error.message) || 'unknown' }],
    }, { status: 500 });
  }
});