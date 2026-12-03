/**
 * duplicateCharacter
 *
 * The fields a duplicated character starts from: who they look like, how they speak, what
 * they come from, and the family they belong to. Their lived experience is NOT copied —
 * no memories, conversations, relationship history, needs, presence, travel, employment
 * links, financials or scene state — so the copy begins as a new person rather than a
 * second copy of someone's life.
 */

// Identity, appearance and reference imagery.
const APPEARANCE_FIELDS = [
  'avatar_url', 'image_avatar_url', 'reference_image_urls', 'avatar_description_text',
  'avatar_generation_prompt', 'appearance_notes', 'appearance_lock', 'ethnicities',
  'gender', 'age', 'appearance_age', 'birthday', 'birth_year', 'zodiac_sign',
  'style_identity', 'fictional_entity_images',
];

// Personality, voice and background.
const PERSONALITY_FIELDS = [
  'profile_summary', 'backstory', 'background_story', 'personality_summary',
  'personality_traits', 'communication_style', 'archetype', 'social_energy',
  'sexual_orientation', 'emotional_triggers_high', 'emotional_triggers_medium',
  'emotional_triggers_deep', 'loyalty_view', 'upset_reaction', 'emotional_baggage',
  'quirks', 'favorites', 'voice_enabled', 'voice_name', 'voice_style_note',
];

// Demographic / biographical information and the family they come from.
const BACKGROUND_FIELDS = [
  'city', 'state', 'age_range', 'occupation', 'education', 'religion', 'religion_custom',
  'belief_level', 'health_status', 'health_habits', 'family_history', 'family_members',
  'character_closet', 'outfit_rotation_enabled',
];

const COPY_FIELDS = [...APPEARANCE_FIELDS, ...PERSONALITY_FIELDS, ...BACKGROUND_FIELDS];

/** A name that no other character already holds: "Marley", "Marley 2", "Marley 3". */
export function nextCharacterName(baseName, existingNames = []) {
  const base = String(baseName || '').trim() || 'Character';
  const taken = new Set((existingNames || []).map((n) => String(n || '').trim().toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  let n = 2;
  while (taken.has(`${base} ${n}`.toLowerCase())) n += 1;
  return `${base} ${n}`;
}

export function buildDuplicatePayload(character, { ownerEmail, existingNames = [] } = {}) {
  if (!character) return null;

  const payload = {};
  for (const field of COPY_FIELDS) {
    const value = character[field];
    if (value === undefined || value === null) continue;
    payload[field] = typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : value;
  }

  // Reference imagery is shared, not moved: the original keeps its own record untouched.
  payload.name = nextCharacterName(character.name || character.display_name, existingNames);
  payload.character_type = character.character_type || 'active_created_character';
  payload.status = 'active';
  payload.life_status = 'alive';
  payload.owner_email = ownerEmail || character.owner_email;
  payload.created_by_role = character.created_by_role || 'user';
  payload.data_scope = character.data_scope || 'private_user';
  payload.visibility_scope = character.visibility_scope || 'account_private';
  payload.is_active_character = false;
  payload.is_protected = false;
  payload.protected_active = false;
  payload.is_test_character = false;
  payload.is_disposable = false;

  return payload;
}