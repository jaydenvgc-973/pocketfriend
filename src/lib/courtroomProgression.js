/**
 * courtroomProgression.js — WHAT COMES NEXT IN THIS PROCEEDING.
 *
 * The courthouse strip already carries the courtroom activities, and the roles the setup
 * assigned already decide who may perform each one. This file adds one thing: it reads what
 * has actually happened in this room and says which of those activities make sense next, so
 * the user can see the way the proceeding is going.
 *
 * It is guidance, never a gate. Nothing here enables, disables, reorders or blocks an
 * activity, and no case is forced through one fixed sequence: a hearing may go straight to a
 * ruling, a sentencing hearing never becomes a trial, and an activity performed out of order
 * is still a real part of the case. The stage is read from the record, and the record only
 * ever grows by what the user or the court actually did.
 *
 * It narrates nothing and records no outcome — the established Scenes narrative does that.
 */

import { courtActors } from './courtroomActions';

/** The activities already performed in this case, in order. */
export function courtProceedings(courtCase) {
  return Array.isArray(courtCase?.proceedings) ? courtCase.proceedings : [];
}

/** This case, with one more activity recorded against it. */
export function recordCourtAction(courtCase, actionId) {
  if (!courtCase || !actionId) return courtCase;
  const proceedings = [...courtProceedings(courtCase), { id: actionId, at: new Date().toISOString() }];
  return { ...courtCase, proceedings };
}

const performedIds = (courtCase) => new Set(courtProceedings(courtCase).map((p) => p?.id).filter(Boolean));

/** Whether someone holding the role responsible for this activity is in this proceeding. */
function hasActorFor(courtCase, actionId) {
  return courtActors(courtCase, actionId).length > 0;
}

/**
 * The activities that make sense next, in the order this kind of proceeding usually reaches
 * them. Only steps with a person responsible for them are offered, so the strip never points
 * at a jury step in a case with no jury or at a prosecution step with no prosecutor.
 */
function applicableSteps(courtCase) {
  const type = courtCase?.case_type || 'other';
  const steps = ['court_open'];

  // A sentencing hearing is not a trial and never becomes one.
  if (type === 'sentencing') return [...steps, 'gov_sentence', 'court_adjourn'];

  if (type === 'criminal') steps.push('court_read_charges');
  if (['criminal', 'municipal', 'other'].includes(type)) steps.push('court_plea');

  // Each side answers for itself: the prosecution's opening belongs to the prosecution.
  if (hasActorFor(courtCase, 'court_opening_prosecution')) steps.push('court_opening_prosecution');
  else if (hasActorFor(courtCase, 'court_opening')) steps.push('court_opening');
  if (hasActorFor(courtCase, 'court_opening_defense')) steps.push('court_opening_defense');

  steps.push('court_present_evidence');
  if (hasActorFor(courtCase, 'court_call_witness')) steps.push('court_call_witness');

  if (hasActorFor(courtCase, 'court_closing_prosecution')) steps.push('court_closing_prosecution');
  if (hasActorFor(courtCase, 'court_closing_defense')) steps.push('court_closing_defense');

  // A jury reaches its own findings; without one the judge decides.
  if (hasActorFor(courtCase, 'court_deliberate')) steps.push('court_deliberate', 'court_verdict');
  else if (hasActorFor(courtCase, 'court_ruling')) steps.push('court_ruling');

  if (type === 'criminal' && hasActorFor(courtCase, 'gov_sentence')) steps.push('gov_sentence');
  steps.push('court_adjourn');
  return steps;
}

/**
 * The next activities for this proceeding — the first unperformed steps that have someone
 * responsible for them. Empty once the court has adjourned.
 */
export function recommendedCourtActions(courtCase) {
  if (!courtCase) return [];
  const done = performedIds(courtCase);
  if (done.has('court_adjourn')) return [];
  return applicableSteps(courtCase)
    .filter((id) => !done.has(id) && hasActorFor(courtCase, id))
    .slice(0, 3);
}

/** What each courtroom activity is called in the room's own words. */
const COURT_ACTION_LABELS = {
  court_open: 'call the court to order',
  court_read_charges: 'read the charges',
  court_opening: 'hear an opening statement',
  court_opening_prosecution: 'hear the prosecution\u2019s opening statement',
  court_opening_defense: 'hear the defense\u2019s opening statement',
  court_testimony: 'hear testimony',
  court_call_witness: 'call a witness',
  court_present_evidence: 'take evidence',
  court_cross_examine: 'hear cross-examination',
  court_objection: 'rule on an objection',
  court_closing_prosecution: 'hear the prosecution\u2019s closing argument',
  court_closing_defense: 'hear the defense\u2019s closing argument',
  court_deliberate: 'send the jury to deliberate',
  court_verdict: 'receive the verdict',
  court_ruling: 'deliver a ruling',
  court_civil_dispute: 'hear the civil dispute',
  court_plea: 'take a plea',
  court_bail: 'hear a bail matter',
  court_dismiss: 'dismiss the charges',
  gov_sentence: 'pronounce sentence',
  gov_contempt: 'hold someone in contempt',
  court_adjourn: 'adjourn',
};

export function courtActionLabel(actionId) {
  return COURT_ACTION_LABELS[actionId] || null;
}

const STAGE_LABEL = {
  convened: 'opening',
  open: 'opening',
  plea: 'plea',
  opening: 'opening statements',
  evidence: 'evidence',
  closing: 'closing arguments',
  decided: 'findings',
  sentenced: 'sentencing',
  adjourned: 'adjournment',
};

/**
 * A NARRATIVE SUMMARY OF THIS CASE — what the court would need to continue from here.
 *
 * It is written from the proceeding's own record: the roles, the actions actually taken and
 * the stage the case reached. It is deliberately a summary and never a transcript: the
 * individual dialogue of the room is not copied into it.
 */
export function summarizeCourtCase(courtCase) {
  if (!courtCase) return '';
  const lines = [];
  const roles = (courtCase.assignments || [])
    .map((a) => `${a.roleLabel}: ${a.name}${a.remote ? ' (taking part remotely)' : ''}`);
  if (roles.length > 0) lines.push(`Courtroom roles: ${roles.join('; ')}.`);

  // The actions taken, in order, with repeats counted — never each exchange.
  const order = [];
  const counts = new Map();
  courtProceedings(courtCase).forEach((step) => {
    const label = courtActionLabel(step?.id);
    if (!label) return;
    if (!counts.has(label)) { counts.set(label, 0); order.push(label); }
    counts.set(label, counts.get(label) + 1);
  });
  if (order.length > 0) {
    lines.push(`In earlier proceedings the court ${order
      .map((label) => (counts.get(label) > 1 ? `${label} (${counts.get(label)} times)` : label))
      .join(', then ')}.`);
  } else {
    lines.push('The case had been called and the proceedings had not gone beyond that.');
  }

  const stage = courtProceedingStage(courtCase);
  if (stage) lines.push(`The case had reached the ${STAGE_LABEL[stage] || stage} stage.`);
  return lines.join(' ');
}

/** How far this proceeding has actually got, in the words a courtroom would use. */
export function courtProceedingStage(courtCase) {
  if (!courtCase) return null;
  const done = performedIds(courtCase);
  if (done.has('court_adjourn')) return 'adjourned';
  if (done.has('gov_sentence')) return 'sentenced';
  if (done.has('court_verdict') || done.has('court_ruling')) return 'decided';
  if (done.has('court_closing_prosecution') || done.has('court_closing_defense')) return 'closing';
  if (done.has('court_present_evidence') || done.has('court_call_witness')) return 'evidence';
  if (done.has('court_opening_prosecution') || done.has('court_opening') || done.has('court_opening_defense')) return 'opening';
  if (done.has('court_plea') || done.has('court_read_charges')) return 'plea';
  if (done.has('court_open')) return 'open';
  return 'convened';
}