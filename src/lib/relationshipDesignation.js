/**
 * relationshipDesignation.js — what a connection is called on a profile.
 *
 * The word shown for a character-to-character connection is read from that connection's
 * own Friendship meter, so the label and the meter can never tell two different stories.
 * A family connection keeps the family word it was recorded with ("sister" is never
 * renamed "close friend"), and the account holder's own entry keeps its own wording.
 */

const BANDS = [
  [92, 'best friend'],
  [80, 'close friend'],
  [65, 'friend'],
  [50, 'friendly'],
  [30, 'acquaintance'],
  [15, 'someone they have met'],
  [0, 'stranger'],
];

const FAMILY_TYPES = new Set([
  'family', 'mother', 'father', 'mom', 'dad', 'parent', 'son', 'daughter', 'child',
  'sister', 'brother', 'sibling', 'half-sister', 'half-brother', 'stepsister', 'stepbrother',
  'step-mother', 'step-father', 'stepmother', 'stepfather', 'grandmother', 'grandfather',
  'grandma', 'grandpa', 'grandparent', 'granddaughter', 'grandson', 'grandchild',
  'aunt', 'uncle', 'niece', 'nephew', 'cousin', 'wife', 'husband', 'spouse',
  'mother-in-law', 'father-in-law', 'sister-in-law', 'brother-in-law',
  'son-in-law', 'daughter-in-law', 'guardian', 'ward',
  // A family connection with no determined relationship is still family.
  'unknown connection',
]);

/** The designation this connection's Friendship meter earns it. */
export function relationshipDesignation(rel) {
  const type = String(rel?.relationship_type || '').trim();
  if (rel?.participant_type === 'user' || rel?._is_user === true) return type;
  if (rel?.is_family === true || rel?._from_family === true || FAMILY_TYPES.has(type.toLowerCase())) return type || 'family';

  const friendship = Number(rel?.friendship_level);
  const value = Number.isFinite(friendship) ? friendship : 25;
  return (BANDS.find(([min]) => value >= min) || [0, 'stranger'])[1];
}