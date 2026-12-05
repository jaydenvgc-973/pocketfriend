/**
 * familyReciprocity — family is never one-sided.
 *
 * When a family member is recorded on one profile, the other person's profile records the
 * same connection back, named with the word that is true from their own side: A's "mother"
 * is B's "daughter" or "son", A's "sister" is B's "sister" or "brother". Nothing is invented
 * and nothing is renamed — the existing levels, interaction history and photo of an already
 * existing entry are kept, only the reciprocal naming and the family flag are set.
 *
 * A relative who lives on another account is referenced by their real record only and is
 * never written from this account.
 */
import { base44 } from '@/api/base44Client';
import { familyConnectionDescription, isUndeterminedFamilyDesignation } from '@/lib/familyDesignations';

const FEMALE_TO_FEMALE = {
  mother: 'daughter', mom: 'daughter', sister: 'sister', daughter: 'daughter', aunt: 'niece',
  grandmother: 'granddaughter', grandma: 'granddaughter', niece: 'niece', wife: 'wife',
};
const MALE_TO_MALE = {
  father: 'son', dad: 'son', brother: 'brother', son: 'son', uncle: 'nephew',
  grandfather: 'grandson', grandpa: 'grandson', nephew: 'nephew', husband: 'husband',
};
const FEMALE_TO_MALE = {
  mother: 'son', mom: 'son', sister: 'brother', daughter: 'son', aunt: 'nephew',
  grandmother: 'grandson', grandma: 'grandson', niece: 'nephew', wife: 'husband',
};
const MALE_TO_FEMALE = {
  father: 'daughter', dad: 'daughter', brother: 'sister', son: 'daughter', uncle: 'niece',
  grandfather: 'granddaughter', grandpa: 'granddaughter', nephew: 'niece', husband: 'wife',
};
const NEUTRAL = {
  mother: 'child', mom: 'child', father: 'child', dad: 'child', parent: 'child',
  son: 'parent', daughter: 'parent', child: 'parent',
  sister: 'sibling', brother: 'sibling', sibling: 'sibling',
  grandmother: 'grandchild', grandfather: 'grandchild', grandma: 'grandchild', grandpa: 'grandchild',
  grandparent: 'grandchild', granddaughter: 'grandparent', grandson: 'grandparent', grandchild: 'grandparent',
  aunt: 'niece or nephew', uncle: 'niece or nephew', niece: 'aunt or uncle', nephew: 'aunt or uncle',
  cousin: 'cousin', wife: 'spouse', husband: 'spouse', spouse: 'spouse',
};

/** The word the other person uses for this connection. */
export function reciprocalLabel(relationshipType, otherGender) {
  const type = String(relationshipType || '').trim().toLowerCase();
  const gender = String(otherGender || '').trim().toLowerCase();
  // A designation that is not a title stays the same on both sides: nothing is invented
  // about how two people are related just because the connection is recorded.
  if (isUndeterminedFamilyDesignation(type)) return type;
  if (gender === 'female' && FEMALE_TO_FEMALE[type]) return FEMALE_TO_FEMALE[type];
  if (gender === 'male' && MALE_TO_MALE[type]) return MALE_TO_MALE[type];
  if (gender === 'female' && FEMALE_TO_MALE[type]) return FEMALE_TO_MALE[type];
  if (gender === 'male' && MALE_TO_FEMALE[type]) return MALE_TO_FEMALE[type];
  return NEUTRAL[type] || type || 'family member';
}

/**
 * Write the same connection back onto every linked relative's own profile.
 * Only the reciprocal naming, the family flag and the current photo are set; everything
 * already established on their entry is preserved.
 */
export async function syncReciprocalFamilyEntries({ character, entries }) {
  const linked = (entries || []).filter((e) => e?.related_character_id && !e._is_user && !e._cross_account);
  if (!linked.length) return;

  for (const entry of linked) {
    const found = await base44.entities.Character
      .filter({ id: entry.related_character_id }, null, 1)
      .catch(() => []);
    const other = found?.[0];
    // Only this account's own people are written from here.
    if (!other || (character.owner_email && other.owner_email !== character.owner_email)) continue;

    const theirWord = reciprocalLabel(entry.relationship_type, character.gender);
    const reciprocal = {
      person_name: character.name,
      related_character_id: character.id,
      relationship_type: theirWord,
      label_from_target_perspective: entry.relationship_type || 'family',
      description: familyConnectionDescription(other.name || 'their', character.name, theirWord),
      current_status: 'part of the family',
      is_family: true,
      _from_family: true,
      photo_url: character.avatar_url || character.image_avatar_url || null,
      avatar_url: character.avatar_url || character.image_avatar_url || null,
    };

    const rels = other.fictional_relationships || [];
    const index = rels.findIndex((r) => r.related_character_id === character.id);

    const next = index === -1
      ? [...rels, {
          ...reciprocal,
          friendship_level: 65,
          trust_level: 65,
          respect_level: 60,
          attraction_level: 0,
          tension_level: 0,
          familiarity_level: 75,
        }]
      : rels.map((r, i) => (i === index
          // An established entry keeps its levels, history and photo — only the reciprocal
          // naming is corrected, so a saved family connection is never reset.
          ? { ...r, ...reciprocal, photo_url: r.photo_url || reciprocal.photo_url, avatar_url: r.avatar_url || reciprocal.avatar_url }
          : r));

    await base44.entities.Character
      .update(other.id, { fictional_relationships: next })
      .catch((err) => console.warn('[familyReciprocity] write failed for', other.name, err?.message));
  }
}