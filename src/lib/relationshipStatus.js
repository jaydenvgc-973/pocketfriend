/**
 * relationshipStatus.js — a character's overall romantic standing.
 *
 * Relationship Status is one fact about a character. It is NOT a relationship system and it
 * never replaces the individual connections: those stay in Character.fictional_relationships
 * and the Family Member list, and they remain the authority for who a character is actually
 * connected to. This module only reads those existing records and answers two questions:
 *
 *   • what is this character's overall romantic standing, and
 *   • which people, if any, is that standing about?
 *
 * ── WHAT ESTABLISHES WHAT ────────────────────────────────────────────────────
 * The existing romantic designations are recognised exactly as they already exist, and each
 * one establishes only what it actually says:
 *
 *   spouse / husband / wife / married / married partner   → Married
 *   engaged / fiancé / fiancée                            → Engaged
 *   life partner / domestic partner / dating exclusive    → Dating Exclusive
 *   dating / partner / significant other / boyfriend …    → Dating
 *   romantic interest / crush / situationship / friends
 *     with benefits / romantic                            → a romantic interest ONLY
 *
 * A romantic interest is never turned into Dating by this module. A partner, life partner or
 * domestic partner is never turned into Married without an established marriage. An ex is
 * never turned into Divorced / Separated: a previous dating relationship is not a previous
 * marriage.
 *
 * ── SINGLE IS THE DEFAULT ────────────────────────────────────────────────────
 * A character with no applicable romantic relationship and no other established status is
 * Single. That is a reading of the records, not a value written into them — nothing is ever
 * stored to make a character Single, and no relationship record is altered by reading.
 *
 * ── AN ESTABLISHED MARRIAGE IS NEVER HIDDEN ──────────────────────────────────
 * An established marriage or engagement in the records always wins over a stored status that
 * says otherwise, so a character who married through any existing pathway shows Married without
 * being asked to establish their relationship again. Every other stored status is honoured as
 * it stands, which is what keeps Single Dating and Divorced / Separated valid with nobody
 * currently attached.
 */

export const RELATIONSHIP_STATUS_OPTIONS = [
  { value: 'single', label: 'Single' },
  { value: 'single_dating', label: 'Single Dating' },
  { value: 'dating', label: 'Dating' },
  { value: 'dating_exclusive', label: 'Dating Exclusive' },
  { value: 'engaged', label: 'Engaged' },
  { value: 'married', label: 'Married' },
  { value: 'divorced_separated', label: 'Divorced / Separated' },
];

export const RELATIONSHIP_STATUS_VALUES = new Set(RELATIONSHIP_STATUS_OPTIONS.map((o) => o.value));

/** The statuses that are about an identified person. */
export const PARTNER_STATUSES = new Set(['dating', 'dating_exclusive', 'engaged', 'married']);

export function relationshipStatusLabel(value) {
  const found = RELATIONSHIP_STATUS_OPTIONS.find((o) => o.value === value);
  return found ? found.label : RELATIONSHIP_STATUS_OPTIONS[0].label;
}

const norm = (value) => String(value || '').trim().toLowerCase();

/**
 * The established romantic designations, grouped by what each one actually establishes.
 * These are the categories already used by People in Their World and the Family Member list.
 */
const DESIGNATION_TIERS = {
  married: ['spouse', 'husband', 'wife', 'married', 'married partner'],
  engaged: ['engaged', 'fiance', 'fiancee', 'fiancé', 'fiancée', 'betrothed'],
  exclusive: ['life partner', 'domestic partner', 'dating exclusive', 'exclusive'],
  dating: ['dating', 'partner', 'boyfriend', 'girlfriend', 'significant other', 'romantic partner'],
  interest: ['romantic interest', 'crush', 'situationship', 'friends with benefits', 'romantic', 'fling'],
  ended: ['ex', 'ex-husband', 'ex-wife', 'ex-boyfriend', 'ex-girlfriend', 'ex-partner', 'ex-fiance', 'ex-fiancee', 'ex-spouse', 'former spouse'],
};

const TIER_RANK = { ended: 0, interest: 1, dating: 2, exclusive: 3, engaged: 4, married: 5 };

/** What one existing designation establishes. Null when it is not a romantic designation. */
export function romanticTier(designation) {
  const value = norm(designation);
  if (!value) return null;
  for (const [tier, labels] of Object.entries(DESIGNATION_TIERS)) {
    if (labels.includes(value)) return tier;
  }
  return null;
}

/**
 * Every romantic connection this character's own existing records already establish, read from
 * People in Their World and the Family Member list. One person reached through both sources is
 * one person: identity is the character id, never the name, and the stronger current standing
 * wins. A tie that was deliberately ended is kept, so it can be shown as history.
 */
export function collectRomanticTies(character) {
  const ties = [];
  const index = new Map();

  const add = (tie) => {
    // A tie that identifies nobody (no character id and no name) is not a person and is never
    // shown as a blank entry.
    if (!tie.characterId && !norm(tie.name)) return;
    const key = tie.characterId ? `id:${tie.characterId}` : `name:${norm(tie.name)}`;
    const existing = index.get(key);
    if (!existing) {
      index.set(key, tie);
      ties.push(tie);
      return;
    }
    const existingRank = existing.ended ? 0 : (TIER_RANK[existing.tier] || 0);
    const nextRank = tie.ended ? 0 : (TIER_RANK[tie.tier] || 0);
    if (nextRank > existingRank) {
      Object.assign(existing, tie);
    } else if (!existing.avatarUrl && tie.avatarUrl) {
      existing.avatarUrl = tie.avatarUrl;
    }
  };

  for (const rel of character?.fictional_relationships || []) {
    const tiers = [romanticTier(rel?.relationship_type), romanticTier(rel?.designation)].filter(Boolean);
    if (tiers.length === 0) continue;
    const tier = tiers.sort((a, b) => TIER_RANK[b] - TIER_RANK[a])[0];
    const ended = rel?.romantic_status_ended_at != null || tier === 'ended';
    add({
      characterId: rel?.related_character_id || null,
      name: rel?.person_name || '',
      avatarUrl: rel?.avatar_url || rel?.photo_url || null,
      isUser: rel?.participant_type === 'user' || rel?._is_user === true,
      tier: ended ? 'ended' : tier,
      ended,
      source: 'relationship',
    });
  }

  for (const member of character?.family_members || []) {
    const tier = romanticTier(member?.relationship_type);
    if (!tier) continue;
    const ended = member?.romantic_status_ended_at != null || tier === 'ended';
    add({
      characterId: member?._linked_character_id || member?.character_id || null,
      name: member?.name || '',
      avatarUrl: member?.avatar_url || null,
      isUser: member?._is_user === true || member?.participant_type === 'user',
      tier: ended ? 'ended' : tier,
      ended,
      source: 'family',
    });
  }

  return ties;
}

/**
 * The standing the character's own existing records establish, with the people it is about.
 * Nothing here is stored and nothing is written — this is a reading.
 */
export function deriveRelationshipStatus(character) {
  const ties = collectRomanticTies(character);
  const current = ties.filter((tie) => !tie.ended);
  const withTier = (tier) => current.filter((tie) => tie.tier === tier);

  let status = 'single';
  // Single shows the character's romantic interests. Having them never makes anyone Dating.
  let associated = withTier('interest');

  if (withTier('married').length > 0) {
    status = 'married';
    associated = withTier('married');
  } else if (withTier('engaged').length > 0) {
    status = 'engaged';
    associated = withTier('engaged');
  } else if (withTier('exclusive').length > 0) {
    status = 'dating_exclusive';
    associated = [...withTier('exclusive'), ...withTier('dating')];
  } else if (withTier('dating').length > 0) {
    status = 'dating';
    associated = withTier('dating');
  }

  return { status, associated, ties };
}

function associatedFor(status, ids, ties) {
  const byId = ids.length > 0 ? ties.filter((tie) => ids.includes(tie.characterId)) : [];

  if (status === 'single' || status === 'single_dating') {
    // Every current romantic interest stays visible — none is chosen and the rest dropped.
    return ties.filter((tie) => !tie.ended && tie.tier === 'interest');
  }
  if (status === 'divorced_separated') {
    return byId.length > 0 ? byId : ties.filter((tie) => tie.ended);
  }
  if (byId.length > 0) return byId;
  return ties.filter((tie) => !tie.ended && ['married', 'engaged', 'exclusive', 'dating'].includes(tie.tier));
}

/**
 * The status the Character Profile shows.
 *
 * `stored` is the character's CharacterRelationshipStatus record, when one exists. A failed or
 * incomplete read passes null — and a null record is never treated as evidence that the
 * character has no relationships: the character's own records are read either way.
 */
export function resolveRelationshipStatus(character, stored) {
  const derived = deriveRelationshipStatus(character);
  const storedStatus = RELATIONSHIP_STATUS_VALUES.has(stored?.status) ? stored.status : null;

  if (!storedStatus) return { ...derived, source: 'records' };

  const establishedCommitment = derived.status === 'married' || derived.status === 'engaged';
  const storedIsUncommitted = !PARTNER_STATUSES.has(storedStatus);
  // A marriage or engagement already established in the records is never hidden by a status
  // that says otherwise. Nothing is written — the established relationship simply shows.
  if (establishedCommitment && storedIsUncommitted) return { ...derived, source: 'records' };

  const ids = (Array.isArray(stored.associated_character_ids) ? stored.associated_character_ids : []).filter(Boolean);
  return {
    status: storedStatus,
    associated: associatedFor(storedStatus, ids, derived.ties),
    ties: derived.ties,
    source: stored.status_source || 'user',
  };
}