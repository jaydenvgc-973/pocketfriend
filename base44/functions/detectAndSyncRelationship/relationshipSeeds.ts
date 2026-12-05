/**
 * relationshipSeeds.ts — the one authority for how a NEW connection starts and how it is
 * named. Imported by the function that creates connections so every new pairing begins at
 * the same honest baseline instead of every meter reading a flat 50.
 *
 * Two things live here:
 *   1. seedRelationshipLevels — the levels a brand-new connection begins with. Someone you
 *      were just introduced to is not already a 50/50 friend; the meters start where the
 *      actual relationship is and grow from there.
 *   2. designationFor / reciprocalLabel — the words a connection is called, derived from the
 *      Friendship meter itself rather than stored separately and drifting out of step.
 */

export const FRIENDSHIP_DESIGNATIONS = [
  { min: 92, label: 'best friend' },
  { min: 80, label: 'close friend' },
  { min: 65, label: 'friend' },
  { min: 50, label: 'friendly' },
  { min: 30, label: 'acquaintance' },
  { min: 15, label: 'someone they have met' },
  { min: 0, label: 'stranger' },
];

/** What the Friendship meter says this connection is. */
export function designationFor(friendshipLevel: number): string {
  const value = Number.isFinite(friendshipLevel) ? friendshipLevel : 0;
  return FRIENDSHIP_DESIGNATIONS.find((band) => value >= band.min)?.label || 'stranger';
}

const FAMILY_TYPES = new Set([
  'family', 'mother', 'father', 'mom', 'dad', 'parent', 'son', 'daughter', 'child',
  'sister', 'brother', 'sibling', 'half-sister', 'half-brother', 'stepsister', 'stepbrother',
  'step-mother', 'step-father', 'stepmother', 'stepfather', 'grandmother', 'grandfather',
  'grandma', 'grandpa', 'grandparent', 'granddaughter', 'grandson', 'grandchild',
  'aunt', 'uncle', 'niece', 'nephew', 'cousin', 'wife', 'husband', 'spouse',
  'mother-in-law', 'father-in-law', 'sister-in-law', 'brother-in-law',
  'son-in-law', 'daughter-in-law', 'guardian', 'ward',
]);

export function isFamilyRelationship(relationshipType: string | null | undefined): boolean {
  return FAMILY_TYPES.has(String(relationshipType || '').trim().toLowerCase());
}

/**
 * The levels a connection begins with.
 *
 * An established relationship (family, a stated long-standing friend, a partner) begins
 * where that relationship actually is. A new introduction begins low, so the meters can
 * mean something and grow through what actually happens between the two people.
 */
export function seedRelationshipLevels(relationshipType: string, depth: string) {
  const type = String(relationshipType || '').trim().toLowerCase();
  const family = isFamilyRelationship(type);

  if (family) {
    const close = ['mother', 'father', 'mom', 'dad', 'parent', 'son', 'daughter', 'child',
      'sister', 'brother', 'sibling', 'wife', 'husband', 'spouse'].includes(type);
    return {
      friendship_level: close ? 80 : 65,
      trust_level: close ? 80 : 65,
      respect_level: close ? 75 : 60,
      attraction_level: type === 'wife' || type === 'husband' || type === 'spouse' ? 60 : 0,
      tension_level: 0,
      familiarity_level: close ? 90 : 75,
      is_family: true,
    };
  }

  if (type === 'romantic') {
    return { friendship_level: 60, trust_level: 55, respect_level: 55, attraction_level: 60, tension_level: 0, familiarity_level: 60, is_family: false };
  }

  if (type === 'coworker' || type === 'classmate') {
    return { friendship_level: 35, trust_level: 35, respect_level: 50, attraction_level: 0, tension_level: 0, familiarity_level: 40, is_family: false };
  }

  if (type === 'enemy') {
    return { friendship_level: 5, trust_level: 5, respect_level: 25, attraction_level: 0, tension_level: 65, familiarity_level: 45, is_family: false };
  }

  if (type === 'friend') {
    return { friendship_level: 60, trust_level: 55, respect_level: 55, attraction_level: 0, tension_level: 0, familiarity_level: 60, is_family: false };
  }

  // A new introduction: they have just met, and nothing more is claimed.
  const introduced = depth === 'introduced';
  return {
    friendship_level: introduced ? 15 : 25,
    trust_level: introduced ? 15 : 25,
    respect_level: 50,
    attraction_level: 0,
    tension_level: 0,
    familiarity_level: introduced ? 10 : 20,
    is_family: false,
  };
}

const FEMALE_TO_MALE: Record<string, string> = {
  mother: 'son', mom: 'son', sister: 'brother', daughter: 'son', aunt: 'nephew',
  grandmother: 'grandson', grandma: 'grandson', niece: 'nephew', wife: 'husband',
};
const MALE_TO_FEMALE: Record<string, string> = {
  father: 'daughter', dad: 'daughter', brother: 'sister', son: 'daughter', uncle: 'niece',
  grandfather: 'granddaughter', grandpa: 'granddaughter', nephew: 'niece', husband: 'wife',
};
const FEMALE_TO_FEMALE: Record<string, string> = {
  mother: 'daughter', mom: 'daughter', sister: 'sister', daughter: 'daughter', aunt: 'niece',
  grandmother: 'granddaughter', grandma: 'granddaughter', niece: 'niece', wife: 'wife',
};
const MALE_TO_MALE: Record<string, string> = {
  father: 'son', dad: 'son', brother: 'brother', son: 'son', uncle: 'nephew',
  grandfather: 'grandson', grandpa: 'grandson', nephew: 'nephew', husband: 'husband',
};
const GENDER_NEUTRAL: Record<string, string> = {
  mother: 'child', mom: 'child', father: 'child', dad: 'child', parent: 'child',
  son: 'parent', daughter: 'parent', child: 'parent',
  sister: 'sibling', brother: 'sibling', sibling: 'sibling',
  grandmother: 'grandchild', grandpa: 'grandchild', grandfather: 'grandchild', grandma: 'grandchild',
  grandparent: 'grandchild', granddaughter: 'grandparent', grandson: 'grandparent', grandchild: 'grandparent',
  aunt: 'niece or nephew', uncle: 'niece or nephew', niece: 'aunt or uncle', nephew: 'aunt or uncle',
  cousin: 'cousin', wife: 'spouse', husband: 'spouse', spouse: 'spouse',
};

/**
 * How the OTHER person would name this connection. A's "sister" is B's "sister" (or
 * "brother"), A's "mother" is B's "daughter" or "son" — never the same word back.
 */
export function reciprocalLabel(relationshipType: string | null | undefined, otherGender?: string | null): string {
  const type = String(relationshipType || '').trim().toLowerCase();
  const gender = String(otherGender || '').trim().toLowerCase();
  const gendered = gender === 'female' ? FEMALE_TO_FEMALE : gender === 'male' ? MALE_TO_MALE : null;
  if (gendered?.[type]) return gendered[type];
  if (gender === 'female' && FEMALE_TO_MALE[type]) return FEMALE_TO_MALE[type];
  if (gender === 'male' && MALE_TO_FEMALE[type]) return MALE_TO_FEMALE[type];
  return GENDER_NEUTRAL[type] || type || 'family member';
}