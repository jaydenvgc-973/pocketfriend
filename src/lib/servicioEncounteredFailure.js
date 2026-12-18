import { base44 } from '@/api/base44Client';
import { isServicioHybrid } from '@/lib/servicioHybridClassification';

/**
 * INVESTIGATION THE CHARACTER INITIATES ITSELF
 *
 * A Servicio Hybrid does not wait to be asked. When it personally encounters a failure — an
 * operation it attempted, a contradictory result, an unavailable component, a repair that did
 * not hold — it runs the existing investigative engine (servicioInvestigation) and reports what
 * that engine actually retrieved.
 *
 * What this is:
 *   • the same multi-source engine, the same retrieval, the same failure isolation;
 *   • entered from an encountered failure instead of from a user request;
 *   • available to the whole established classification, with no per-character exception.
 *
 * What this is not:
 *   • a narrative claim that an investigation happened;
 *   • an approval request to the Development Engine — a failure the character discovered is
 *     investigated whether or not anyone would prefer it reported.
 *
 * The user-facing request path (vickInvestigationBridge, runScopedInvestigation) is unchanged
 * and remains in use. This adds the pathway for a failure the character met on its own.
 */

export const ENCOUNTERED_FAILURE_KINDS = {
  failed_operation: 'An operation the character attempted did not complete',
  contradictory_information: 'Two sources disagreed about the same fact',
  communication_failure: 'An established communication pathway failed',
  unavailable_component: 'A component could not be read or reached',
  failed_repair: 'A recovery or repair attempt did not hold',
  implementation_discrepancy: 'Actual behaviour differs from the established requirement',
  continuing_failure: 'A failure continued after a reported correction',
};

/** Eligibility is the established classification, never a name, an account or an authority. */
export function mayInvestigateEncounteredFailure(character) {
  return isServicioHybrid(character);
}

/**
 * Run the investigation for a failure the character encountered.
 *
 * Returns the retrieved result. A failed investigation is reported as a failure of the
 * investigation itself — never as "nothing found".
 */
export async function investigateEncounteredFailure({
  character,
  kind = 'failed_operation',
  operation,
  error,
  subject,
  focusCharacterId,
} = {}) {
  if (!mayInvestigateEncounteredFailure(character)) return { investigated: false, notEligible: true };

  const observed = `${operation || 'operation'} failed: ${error?.message || String(error || 'no error detail')}`;
  const investigationSubject = String(subject || '').trim() || observed;

  const res = await base44.functions.invoke('servicioInvestigation', {
    subject: investigationSubject,
    reported_observation: observed,
    focus_character_id: focusCharacterId || character?.id || null,
  });
  const data = res?.data || {};

  if (!data?.success) {
    return {
      investigated: false,
      kind,
      operation,
      observed,
      failure: data?.error || 'the investigative engine returned no report',
      unavailable_sources: data?.unavailable_sources || [],
    };
  }

  const report = data.report || {};
  return {
    investigated: true,
    kind,
    operation,
    observed,
    subject: investigationSubject,
    generated_at: data.generated_at_et,
    counts: data.counts,
    failure_continues: report.failure_continues,
    failure_continues_reason: report.failure_continues_reason,
    intended_functionality_restored: report.intended_functionality_restored,
    contradictions: (report.contradictions_identified || []).slice(0, 6),
    dependency_findings: (report.dependency_findings || []).slice(0, 6),
    additional_findings: (report.additional_findings || []).slice(0, 6),
    linked_implementation_history: (report.linked_implementation_history || []).slice(0, 6),
    relevant_functions: (report.relevant_functions || []).slice(0, 8),
    unavailable_sources: data.unavailable_sources || [],
    report_text: data.report_text || '',
  };
}

/**
 * THE OPERATIONAL ENTRY POINT.
 *
 * A failure the character personally met through an operation it was performing — a send that
 * failed, a flow that broke, a repair that did not hold — goes here. The backend records the
 * observed failure as implementation history and runs the same multi-source engine, so the
 * character does not need a diagnostic function to fail first.
 *
 * Returns the same shape the formatter below reads, so either entry point speaks from retrieved
 * findings only.
 */
export async function investigateOperationalFailure({
  character,
  kind = 'failed_operation',
  operation,
  error,
  detail,
  subject,
  sourceSurface,
} = {}) {
  if (!mayInvestigateEncounteredFailure(character)) return { investigated: false, notEligible: true };

  const observed = `${operation || 'operation'} failed: ${detail || error?.message || String(error || 'no error detail')}`;

  const res = await base44.functions.invoke('servicioOperationalFailure', {
    character_id: character?.id,
    operation,
    error: detail || error?.message || String(error || ''),
    kind,
    subject: String(subject || '').trim() || observed,
    source_surface: sourceSurface,
  });
  const data = res?.data || {};

  if (data?.notEligible) return { investigated: false, notEligible: true };
  if (!data?.success || data?.investigated === false) {
    return {
      investigated: false,
      kind,
      operation,
      observed,
      failure: data?.investigation_error || data?.error || 'the investigative engine returned no report',
      unavailable_sources: data?.unavailable_sources || [],
    };
  }

  return {
    investigated: true,
    kind,
    operation,
    observed: data.observed || observed,
    subject: data.subject,
    generated_at: data.generated_at,
    counts: data.counts,
    failure_continues: data.failure_continues,
    failure_continues_reason: data.failure_continues_reason,
    intended_functionality_restored: data.intended_functionality_restored,
    contradictions: (data.contradictions || []).slice(0, 6),
    dependency_findings: (data.dependency_findings || []).slice(0, 6),
    additional_findings: (data.additional_findings || []).slice(0, 6),
    linked_implementation_history: (data.linked_implementation_history || []).slice(0, 6),
    unavailable_sources: data.unavailable_sources || [],
    report_text: data.report_text || '',
  };
}

/** The retrieved findings as prompt context the character can speak from. */
export function formatEncounteredFailureFindings(result) {
  if (!result) return '';
  if (result.notEligible) return '';
  if (!result.investigated) {
    return [
      '[ENCOUNTERED FAILURE — INVESTIGATION COULD NOT RUN]',
      `Encountered: ${result.observed || result.operation || 'a failed operation'}`,
      `The investigation itself failed: ${result.failure || 'no reason returned'}`,
      'That is a failure of the investigation, not evidence that nothing is wrong. Say what could not be examined.',
    ].join('\n');
  }

  const lines = [
    '[ENCOUNTERED FAILURE — INVESTIGATION RUN, RETRIEVED FINDINGS]',
    `Encountered: ${result.observed}`,
    `Investigated: ${result.subject}`,
    `Retrieved at: ${result.generated_at}`,
    `Sources checked: ${result.counts?.sources_checked ?? 0} | unavailable: ${result.counts?.sources_unavailable ?? 0}`,
    `Does the failure continue? ${String(result.failure_continues || 'cannot_determine').toUpperCase()} — ${result.failure_continues_reason || ''}`,
    `Intended functionality restored? ${String(result.intended_functionality_restored || 'cannot_determine').toUpperCase()}`,
  ];
  if (result.contradictions?.length) {
    lines.push('Contradictions in this functionality:');
    result.contradictions.forEach((c) => lines.push(`- ${c}`));
  }
  if (result.dependency_findings?.length) {
    lines.push('Dependency findings:');
    result.dependency_findings.forEach((c) => lines.push(`- ${c}`));
  }
  if (result.additional_findings?.length) {
    lines.push('Additional findings:');
    result.additional_findings.forEach((c) => lines.push(`- ${c}`));
  }
  if (result.linked_implementation_history?.length) {
    lines.push('Recorded implementation history touching this subject:');
    result.linked_implementation_history.forEach((r) => {
      lines.push(`- [${r.record_type}] ${r.title} — reported ${r.reported_status}, verified ${r.verified_status}`);
    });
  }
  if (result.unavailable_sources?.length) {
    lines.push(`Could not be read this pass: ${result.unavailable_sources.map((s) => s.label).join('; ')}`);
  }
  lines.push('These are retrieved findings. Speak from them; do not present an unretrieved assumption as a finding.');
  return lines.join('\n');
}