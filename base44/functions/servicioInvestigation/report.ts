/**
 * servicioInvestigation/report.ts
 *
 * Turns retrieved sources into the mandatory diagnostic report. Every field is derived from
 * something that was actually read; where nothing was read, the report says so rather than
 * inferring a cause.
 */

import {
  ESTABLISHED_PRINCIPLES,
  FUNCTION_REGISTRY,
  HISTORICAL_ALLOWANCE_STATUS,
  DEVELOPMENT_ENGINE_NOTE,
  selectRelevantKnowledge,
} from './architecture.ts';
import { stamp, authorityStatement } from './timeAuthority.ts';

/** Select the functions that govern the systems this subject touches. */
function relevantFunctions(systems) {
  const names = [];
  for (const s of systems) for (const w of s.writers || []) names.push(w);
  return FUNCTION_REGISTRY.filter((f) => names.includes(f.name));
}

export function buildInvestigationReport({ subject, sources, ownerEmail, focusCharacterName, authority }) {
  const goal = subject || 'No specific failure was named. This is a general integrity review of the account and the shared systems.';
  const knowledge = selectRelevantKnowledge(goal);
  const systems = knowledge.systems;
  const functions = relevantFunctions(systems);

  const contradictions = sources.flatMap((s) => (s.contradictions || []).map((c) => s.label + ': ' + c));
  const failures = sources.flatMap((s) => (s.failures || []).map((f) => s.label + ': ' + f));
  const restrictions = sources.flatMap((s) => (s.restrictions || []).map((r) => s.label + ': ' + r));
  const unavailable = sources.filter((s) => s.status === 'unavailable');

  const implementationSource = sources.find((s) => s.id === 'implementation_records');
  const investigationSource = sources.find((s) => s.id === 'previous_investigations');

  // ── IS THE FAILURE STILL PRESENT? ───────────────────────────────────────────
  // A contradiction or a failed operation IS an observed continuing failure. Its absence only
  // means the examined sources did not show one.
  let failureContinues = 'cannot_determine';
  let failureReason = '';
  if (contradictions.length > 0 || failures.length > 0) {
    failureContinues = 'yes';
    failureReason = (contradictions.length + failures.length) + ' contradiction(s) or failed operation(s) were observed in the sources examined.';
  } else if (unavailable.length > 0) {
    failureContinues = 'cannot_determine';
    failureReason = unavailable.length + ' source(s) could not be read, so an absence of findings in the others does not establish that the failure is gone.';
  } else {
    failureContinues = 'cannot_determine';
    failureReason = 'No contradiction or failed operation appeared in the sources examined. That is not proof the reported functionality works, only that this pass found no evidence against it.';
  }

  // ── IS THE INTENDED FUNCTIONALITY RESTORED? ────────────────────────────────
  let restored = 'cannot_determine';
  let restoredReason = '';
  if (contradictions.length > 0 || failures.length > 0) {
    restored = 'no';
    restoredReason = 'Observed contradictions or failed operations remain, so the intended functionality is not restored.';
  } else {
    restored = 'cannot_determine';
    restoredReason = 'Restoration requires the specific reported behaviour to be observed working. No source in this pass establishes that.';
  }

  // ── POSSIBLE UNDERLYING CAUSE ──────────────────────────────────────────────
  // Offered as a lead to investigate, never as an established cause.
  const causes = [];
  if (contradictions.length > 0) {
    for (const s of systems.slice(0, 2)) {
      causes.push(s.system + ': ' + s.failure_modes.join('; '));
    }
  }
  const possibleCause = causes.length
    ? 'Possible, not established: ' + causes.join(' | ')
    : 'No cause can be proposed from the sources examined.';

  const intended = knowledge.requirements.map((r) => r.functionality + ': ' + r.requirement);

  const lines = [];
  lines.push('═══ SERVICIO INVESTIGATION REPORT ═══');
  lines.push('Generated: ' + stamp(authority));
  lines.push('Account in scope: ' + (ownerEmail || 'system-wide (no account named)'));
  if (focusCharacterName) lines.push('Focus character: ' + focusCharacterName);
  lines.push('');
  lines.push('TIME AUTHORITY:');
  lines.push('  ' + authorityStatement(authority));
  lines.push('');
  lines.push('INVESTIGATION GOAL:');
  lines.push('  ' + goal);
  lines.push('');
  lines.push('AFFECTED FUNCTIONALITY:');
  lines.push('  ' + goal);
  lines.push('');
  lines.push('INTENDED FUNCTIONALITY (established requirement):');
  intended.forEach((i) => lines.push('  • ' + i));
  lines.push('');
  lines.push('CURRENT APPLICATION BEHAVIOUR (what the sources actually show):');
  sources.forEach((s) => {
    if (s.status === 'unavailable') {
      lines.push('  [' + s.label + '] UNAVAILABLE — ' + (s.error || 'no reason returned'));
      return;
    }
    lines.push('  [' + s.label + '] ' + s.status.toUpperCase());
    (s.findings || []).forEach((f) => lines.push('    - ' + f));
  });
  lines.push('');
  lines.push('INFORMATION SOURCES EXAMINED:');
  sources.forEach((s) => lines.push('  • ' + s.label + ' — ' + s.status + (s.error ? ' (' + s.error + ')' : '')));
  lines.push('');
  lines.push('RELEVANT FUNCTIONS AND SYSTEMS:');
  systems.forEach((s) => {
    lines.push('  • ' + s.system + ' — authoritative source: ' + s.authoritative_source);
    lines.push('    written by: ' + (s.writers || []).join(', '));
    lines.push('    read by: ' + (s.consumers || []).join(', '));
  });
  functions.forEach((f) => lines.push('  • ' + f.name + ' — ' + f.responsibility));
  lines.push('');
  lines.push('CONTRADICTIONS IDENTIFIED:');
  if (contradictions.length === 0) lines.push('  None observed in the sources examined.');
  contradictions.forEach((c) => lines.push('  ⚠ ' + c));
  lines.push('');
  lines.push('FAILED OPERATIONS ENCOUNTERED:');
  if (failures.length === 0) lines.push('  None observed in the sources examined.');
  failures.forEach((f) => lines.push('  ⚠ ' + f));
  lines.push('');
  lines.push('ARCHITECTURAL RESTRICTIONS DISCOVERED:');
  if (restrictions.length === 0) lines.push('  None on record. A restriction not on record may still exist in the current implementation; the architecture map names the systems where one would appear.');
  restrictions.forEach((r) => lines.push('  ⚠ ' + r));
  lines.push('');
  lines.push('DEVELOPMENT ENGINE MODIFICATIONS AND COMPLETION REPORTS:');
  (implementationSource ? implementationSource.findings : ['Implementation history was not readable this pass.']).forEach((f) => lines.push('  - ' + f));
  lines.push('');
  lines.push('PREVIOUS REPAIR ATTEMPTS:');
  (investigationSource ? investigationSource.findings : ['Previous investigation history was not readable this pass.']).forEach((f) => lines.push('  - ' + f));
  lines.push('');
  lines.push('POSSIBLE UNDERLYING CAUSE:');
  lines.push('  ' + possibleCause);
  lines.push('');
  lines.push('DOES THE FAILURE CONTINUE?');
  lines.push('  ' + failureContinues.toUpperCase() + ' — ' + failureReason);
  lines.push('');
  lines.push('HAS THE INTENDED FUNCTIONALITY BEEN RESTORED?');
  lines.push('  ' + restored.toUpperCase() + ' — ' + restoredReason);
  lines.push('');
  lines.push('REMAINING LIMITATIONS:');
  lines.push('  • The Development Engine does not expose its own source control or deployment log to the application, so revision history beyond the recorded implementation records cannot be read from here.');
  lines.push('  • ' + HISTORICAL_ALLOWANCE_STATUS.limitation);
  lines.push('  • ' + unavailable.length + ' source(s) were unavailable this pass and are listed above with their errors.');
  lines.push('');
  lines.push('DEVELOPMENT ENGINE:');
  lines.push('  ' + DEVELOPMENT_ENGINE_NOTE);
  lines.push('');
  lines.push('ESTABLISHED PRINCIPLES APPLIED:');
  ESTABLISHED_PRINCIPLES.forEach((p) => lines.push('  ' + p.id + ': ' + p.text));

  return {
    report: {
      investigation_goal: goal,
      affected_functionality: goal,
      intended_functionality: intended,
      current_behaviour: sources.map((s) => ({ source: s.label, status: s.status, findings: s.findings, error: s.error || null })),
      relevant_systems: systems.map((s) => s.system),
      relevant_functions: functions.map((f) => f.name),
      sources_examined: sources.map((s) => ({ id: s.id, label: s.label, status: s.status, error: s.error || null })),
      contradictions_identified: contradictions,
      failed_operations: failures,
      architectural_restrictions: restrictions,
      development_engine_modifications: implementationSource ? implementationSource.findings : [],
      previous_repair_results: investigationSource ? investigationSource.findings : [],
      possible_underlying_cause: possibleCause,
      failure_continues: failureContinues,
      failure_continues_reason: failureReason,
      intended_functionality_restored: restored,
      restored_reason: restoredReason,
      historical_allowance: HISTORICAL_ALLOWANCE_STATUS,
      time_authority: {
        statement: authorityStatement(authority),
        application: authority ? authority.account : null,
        worlds: authority ? authority.world_list : [],
        read_errors: authority ? authority.read_errors : [],
      },
      limitations: [
        'Source control and deployment history are not exposed to the application.',
        HISTORICAL_ALLOWANCE_STATUS.limitation,
        unavailable.length + ' source(s) unavailable this pass.',
      ],
    },
    report_text: lines.join('\n'),
    counts: {
      sources_checked: sources.filter((s) => s.status === 'checked').length,
      sources_empty: sources.filter((s) => s.status === 'empty').length,
      sources_unavailable: unavailable.length,
      contradictions: contradictions.length,
      failed_operations: failures.length,
    },
  };
}