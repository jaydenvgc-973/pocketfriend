/**
 * romanticEligibility.js — who may take part in a romantic or intimate activity together.
 *
 * One question, asked about exactly two people: do THEY have an established family
 * relationship that makes a romantic or intimate activity between them inappropriate?
 *
 * It is never asked about a character's titles in general. A family designation is relative
 * to one specific person: being someone's mother, aunt, uncle, cousin or grandparent says
 * nothing about that person's eligibility with anybody else. Two people who merely share a
 * relative — a child's mother and father, a niece's aunt and uncle — have no prohibited
 * relationship with each other and stay eligible.
 *
 * A character's classification (including NPC Family Member) is never read here. Only the
 * relationship actually established between the two individuals counts.
 *
 * Nothing is created, rewritten or inferred: no marriages, no partnerships, no relationship
 * meters. This decides availability of an activity, and nothing else.
 */

import { getCharacterSleepState } from './characterSleepState.js';

/** The romantic and intimate activities this governs. */
export const ROMANTIC_ACTIVITY_IDS = new Set(['kiss', 'flirt_with', 'moonwink']);

export function isRomanticActivity(actionOrId) {
  const id = typeof actionOrId === 'string' ? actionOrId : actionOrId?.id;
  return ROMANTIC_ACTIVITY_IDS.has(id);
}

const norm = (v) => String(v || '').trim().toLowerCase();

// The relationship labels that describe a prohibited family relationship when they appear
// between the two people themselves. In-laws, step relations and chosen family are not in
// this list: the prohibited relationships are the ones established as parent, child,
// sibling, cousin, aunt/uncle, niece/nephew, grandparent and grandchild.
const PARENT_LABEL = /^(mother|mom|mommy|mama|ma|mum|father|dad|daddy|papa|pa|parent|parents)$/;
const CHILD_LABEL = /^(son|daughter|child|kid|baby|infant|newborn)$/;
const SIBLING_LABEL = /^(brother|sister|sibling|half[\s-]?brother|half[\s-]?sister|twin)$/;
const COUSIN_LABEL = /^cousin/;
const AUNT_UNCLE_LABEL = /^(aunt|auntie|uncle)$/;
const NIECE_NEPHEW_LABEL = /^(niece|nephew)$/;
const GRANDPARENT_LABEL = /^(grandmother|grandma|grandmom|grandfather|grandpa|grandad|grandparent|great[\s-]?grandmother|great[\s-]?grandfather)$/;
const GRANDCHILD_LABEL = /^(grandson|granddaughter|grandchild|great[\s-]?grandson|great[\s-]?granddaughter)$/;

const PROHIBITED_LABEL_TESTS = [
  PARENT_LABEL, CHILD_LABEL, SIBLING_LABEL, COUSIN_LABEL,
  AUNT_UNCLE_LABEL, NIECE_NEPHEW_LABEL, GRANDPARENT_LABEL, GRANDCHILD_LABEL,
];

function isProhibitedLabel(label) {
  const value = norm(label);
  if (!value) return false;
  return PROHIBITED_LABEL_TESTS.some((test) => test.test(value));
}

/** The character id an established family entry points at, when it carries one. */
function entryLinkId(entry) {
  if (!entry) return null;
  const direct = entry.character_id || entry.related_character_id || entry._linked_character_id;
  if (direct) return direct;
  const m = String(entry._member_id || '').match(/^birth_(?:mother|father|parent)_(.+)$/);
  return m ? m[1] : null;
}

/** True when this entry is about the other person — by id, or by the name already stored. */
function entryIsAbout(entry, other) {
  if (!entry || !other) return false;
  const link = entryLinkId(entry);
  if (link && other.id && link === other.id) return true;
  const entryName = norm(entry.name || entry.person_name || entry.character_name);
  const otherName = norm(other.name || other.display_name);
  return !!entryName && !!otherName && entryName === otherName;
}

/**
 * The family labels this person's own record establishes with the other person.
 * Read from the entries the app's family and relationship systems already write.
 */
function labelsBetween(person, other) {
  if (!person || !other) return [];
  const labels = [];

  for (const member of person.family_members || []) {
    if (!entryIsAbout(member, other)) continue;
    if (member.relationship_type) labels.push(member.relationship_type);
  }
  for (const rel of person.fictional_relationships || []) {
    if (!entryIsAbout(rel, other)) continue;
    if (rel.relationship_type) labels.push(rel.relationship_type);
  }
  return labels;
}

/**
 * Is a romantic or intimate activity prohibited between these two people?
 *
 * Only the relationship established BETWEEN THEM is examined, in both directions — the
 * parent's own entry naming the child, and the child's entry naming the parent, describe
 * the same relationship.
 *
 * @param {object} personA
 * @param {object} personB
 * @returns {{ blocked: boolean, reason: string|null }}
 */
export function familyRomanticBarrier(personA, personB) {
  if (!personA || !personB || personA.id === personB.id) return { blocked: false, reason: null };

  const labels = [...labelsBetween(personA, personB), ...labelsBetween(personB, personA)];
  if (!labels.some(isProhibitedLabel)) return { blocked: false, reason: null };

  const a = personA.name || personA.display_name || 'They';
  const b = personB.name || personB.display_name || 'them';
  return {
    blocked: true,
    reason: `${a} and ${b} are family — that isn't something that happens between them.`,
  };
}

/**
 * Is this person asleep right now, by the app's authoritative sleep status?
 * Used only where an activity requires them to be awake; it never changes their state.
 */
export function isAsleepNow(person, locationMap = null) {
  if (!person) return false;
  return getCharacterSleepState(person, locationMap).isAsleep === true;
}

/**
 * Why this pair cannot take part in this activity together, or null when they can.
 *
 *   - a romantic/intimate activity between established family members → blocked
 *   - Moonwink while either person is asleep → blocked
 *
 * Everything else — age, consent, presence — keeps its own existing rules.
 */
export function pairingBarrier({ action, personA, personB, locationMap = null }) {
  const id = typeof action === 'string' ? action : action?.id;
  if (!personA || !personB) return null;

  if (isRomanticActivity(id)) {
    const family = familyRomanticBarrier(personA, personB);
    if (family.blocked) return family.reason;
  }

  if (id === 'moonwink') {
    const aName = personA.name || personA.display_name || 'They';
    const bName = personB.name || personB.display_name || 'they';
    if (isAsleepNow(personA, locationMap)) return `${aName} is asleep — not now.`;
    if (isAsleepNow(personB, locationMap)) return `${bName} is asleep — not now.`;
  }

  return null;
}