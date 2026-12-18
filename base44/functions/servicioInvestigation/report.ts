/**
 * servicioInvestigation/report.ts
 *
 * Turns retrieved sources into the mandatory diagnostic report. Every field is derived from
 * something that was actually read; where nothing was read, the report says so rather than
 * inferring a cause.
 */

import {
  ARCHITECTURE_MAP,
  ESTABLISHED_PRINCIPLES,
  FUNCTION_REGISTRY,
  HISTORICAL_ALLOWANCE_STATUS,
  DEVELOPMENT_ENGINE_NOTE,
  SOURCE_SYSTEM_MAP,
  selectRelevantKnowledge,
} from './architecture.ts';
import { stamp, authorityStatement } from './timeAuthority.ts';

/** Select the functions that govern the systems this subject touches. */
function relevantFunctions(systems) {
  const names = [];
  for (const s of systems) for (const w of s.writers || []) names.push(w);
  return FUNCTION_REGISTRY.filter((f) => names.includes(f.name));
}

/** The record types a system's own truth is stored in, used to connect systems to each other. */
function entityNamesOf(system) {
  const text = [system?.authoritative_source || '', ...(system?.dependencies || [])].join(' ');
  return new Set(text.match(/\b[A-Z][A-Za-z]+\b/g) || []);
}

/**
 * Group the sources by how they relate to the subject.
 *
 *   subject     — evidence about the functionality under investigation
 *   dependency  — evidence about a system that shares records with it
 *   additional  — anything else the pass discovered
 *
 * The grouping is for accurate interpretation, never for suppression: every group is reported
 * in full, and the investigating character sees all three.
 */
function categorizeSources(sources, systems) {
  const relevant = new Set((systems || []).map((s) => s.system));
  const relevantEntities = new Set();
  for (const s of systems || []) for (const n of entityNamesOf(s)) relevantEntities.add(n);

  const groups = { subject: [], dependency: [], additional: [] };
  for (const source of sources || []) {
    const owned = SOURCE_SYSTEM_MAP[source.id] || [];
    // A general review names no specific subject, so everything is evidence about the account.
    if (relevant.size === 0 || owned.some((n) => relevant.has(n))) {
      groups.subject.push(source);
      continue;
    }
    const isDependency = owned.some((name) => {
      const sys = ARCHITECTURE_MAP.find((s) => s.system === name);
      if (!sys) return false;
      return [...entityNamesOf(sys)].some((n) => relevantEntities.has(n));
    });
    if (isDependency) groups.dependency.push(source);
    else groups.additional.push(source);
  }
  return groups;
}

export function buildInvestigationReport({ subject, sources, ownerEmail, focusCharacterName, authority }) {
  const goal = subject || 'No specific failure was named. This is a general integrity review of the account and the shared systems.';
  const knowledge = selectRelevantKnowledge(goal);
  const systems = knowledge.systems;
  const functions = relevantFunctions(systems);

  // ── ORGANISATION ───────────────────────────────────────────────────────────
  // Findings are grouped by how they relate to the subject, so an unrelated failure is never
  // read as evidence about the investigated functionality, and a related one is never lost in a
  // general list. Every group is reported; nothing is suppressed or narrowed.
  const groups = categorizeSources(sources, systems);
  const collect = (list, key) => list.flatMap((s) => (s[key] || []).map((x) => s.label + ': ' + x));

  const contradictions = collect(groups.subject, 'contradictions');
  const failures = collect(groups.subject, 'failures');
  const restrictions = collect(sources, 'restrictions');

  const dependencyContradictions = collect(groups.dependency, 'contradictions');
  const dependencyFailures = collect(groups.dependency, 'failures');
  const additionalContradictions = collect(groups.additional, 'contradictions');
  const additionalFailures = collect(groups.additional, 'failures');

  const unavailable = sources.filter((s) => s.status === 'unavailable');
  const subjectUnavailable = groups.subject.filter((s) => s.status === 'unavailable');

  const implementationSource = sources.find((s) => s.id === 'implementation_records');
  const investigationSource = sources.find((s) => s.id === 'previous_investigations');

  // ── IS THE FAILURE STILL PRESENT? ───────────────────────────────────────────
  // The answer is based on evidence about the investigated functionality itself. A failure in an
  // unrelated system is a real finding, reported in full, but it is not evidence that this
  // functionality is broken.
  const otherFindings = dependencyContradictions.length + dependencyFailures.length
    + additionalContradictions.length + additionalFailures.length;
  let failureContinues = 'cannot_determine';
  let failureReason = '';
  if (contradictions.length > 0 || failures.length > 0) {
    failureContinues = 'yes';
    failureReason = (contradictions.length + failures.length) + ' contradiction(s) or failed operation(s) were observed in the sources that evidence this functionality.';
  } else if (subjectUnavailable.length > 0) {
    failureContinues = 'cannot_determine';
    failureReason = subjectUnavailable.length + ' source(s) evidencing this functionality could not be read, so an absence of findings elsewhere does not establish that the failure is gone.';
  } else {
    failureContinues = 'cannot_determine';
    failureReason = 'No contradiction or failed operation appeared in the sources that evidence this functionality. That is not proof the reported behaviour works, only that this pass found no evidence against it.';
  }
  if (otherFindings > 0) {
    failureReason += ' ' + otherFindings + ' further finding(s) concern dependencies or other systems; they are reported below and do not by themselves establish this functionality\'s status.';
  }

  // ── IS THE INTENDED FUNCTIONALITY RESTORED? ────────────────────────────────
  let restored = 'cannot_determine';
  let restoredReason = '';
  if (contradictions.length > 0 || failures.length > 0) {
    restored = 'no';
    restoredReason = 'Observed contradictions or failed operations in this functionality\'s own sources remain, so the intended behaviour is not restored.';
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

  // Implementation records are linked to this investigation through the systems and functions
  // they actually name, so a change that touched this subject is found even when its title does
  // not mention the subject.
  const implementationRecords = (implementationSource?.evidence?.records) || [];
  const relevantNames = new Set([
    ...systems.map((s) => s.system),
    ...functions.map((f) => f.name),
  ]);
  const linkedImplementations = implementationRecords.filter((r) =>
    (r.affected_systems || []).some((n) => relevantNames.has(n)) ||
    (r.affected_function_names || []).some((n) => relevantNames.has(n))
  );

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
  lines.push('CONTRADICTIONS IDENTIFIED — ASSOCIATED WITH THE INVESTIGATED FUNCTIONALITY:');
  if (contradictions.length === 0) lines.push('  None observed in the sources that evidence this functionality.');
  contradictions.forEach((c) => lines.push('  ⚠ ' + c));
  lines.push('');
  lines.push('FAILED OPERATIONS — ASSOCIATED WITH THE INVESTIGATED FUNCTIONALITY:');
  if (failures.length === 0) lines.push('  None observed in the sources that evidence this functionality.');
  failures.forEach((f) => lines.push('  ⚠ ' + f));
  lines.push('');
  lines.push('DEPENDENCY AND INTERCONNECTED-SYSTEM FINDINGS:');
  if (dependencyContradictions.length + dependencyFailures.length === 0) {
    lines.push('  None observed in the connected systems examined.');
  }
  dependencyContradictions.forEach((c) => lines.push('  ⚠ ' + c));
  dependencyFailures.forEach((f) => lines.push('  ⚠ ' + f));
  lines.push('');
  lines.push('ADDITIONAL FINDINGS DISCOVERED DURING THE INVESTIGATION:');
  if (additionalContradictions.length + additionalFailures.length === 0) {
    lines.push('  None observed beyond the subject and its dependencies.');
  }
  additionalContradictions.forEach((c) => lines.push('  ⚠ ' + c));
  additionalFailures.forEach((f) => lines.push('  ⚠ ' + f));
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
  lines.push('IMPLEMENTATION HISTORY LINKED TO THIS SUBJECT:');
  if (linkedImplementations.length === 0) {
    lines.push('  No recorded implementation names this subject\'s systems or functions. That means none was recorded, not that no change occurred.');
  }
  linkedImplementations.forEach((r) => {
    lines.push('  - [' + r.record_type + '] "' + r.title + '" — reported ' + r.reported_status + ', verified ' + r.verified_status +
      (r.affected_systems?.length ? ' | systems: ' + r.affected_systems.join(', ') : '') +
      (r.affected_function_names?.length ? ' | functions: ' + r.affected_function_names.join(', ') : ''));
  });
  lines.push('');
  lines.push('WHAT THIS REPORT IS MADE OF:');
  lines.push('  Retrievable now: ' + sources.filter((s) => s.status !== 'unavailable').length + ' source(s) read records during this pass.');
  lines.push('  Maintained descriptions: the architecture map, function registry and established requirements (' + systems.length + ' system(s) relevant to this subject). These describe intended structure; they are not observations, and a current implementation may itself contradict them.');
  lines.push('  Unavailable: ' + unavailable.length + ' source(s) could not be read this pass' + (unavailable.length ? ' — ' + unavailable.map((s) => s.label).join('; ') : '') + '.');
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
      linked_implementation_history: linkedImplementations,
      findings_by_relationship_to_subject: {
        subject: groups.subject.map((s) => s.id),
        dependency: groups.dependency.map((s) => s.id),
        additional: groups.additional.map((s) => s.id),
      },
      dependency_findings: [...dependencyContradictions, ...dependencyFailures],
      additional_findings: [...additionalContradictions, ...additionalFailures],
      evidence_classification: {
        retrievable_now: sources.filter((s) => s.status !== 'unavailable').map((s) => s.id),
        maintained_descriptions: ['architecture map', 'function registry', 'established requirements'],
        unavailable: unavailable.map((s) => ({ id: s.id, error: s.error })),
      },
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