import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

/**
 * setCharacterRelationshipStatus
 *
 * Establishes a character's overall Relationship Status and keeps the character's OWN existing
 * records consistent with it. It is not a relationship engine: the individual connections stay
 * in Character.fictional_relationships and the Family Member list, and this function only writes
 * the applicable tie for the people the status is about.
 *
 * ── WHAT IT MAY WRITE ────────────────────────────────────────────────────────
 *   • the status record (CharacterRelationshipStatus) — the established standing and its history;
 *   • on the character the caller owns: the applicable bilateral relationship designation and,
 *     for an engagement or marriage, the Family Member designation.
 *
 * It never writes another account's character. A cross-account relationship is recorded on the
 * caller's own character and remains valid and visible; the other account's record is untouched.
 *
 * ── WHAT IT NEVER TOUCHES ────────────────────────────────────────────────────
 * Meters (friendship, trust, respect, Social Pull, romantic, tension, chosen family, jealousy),
 * memories, backstory, orientation, ownership, character type, unrelated relationships and
 * unrelated family members. A change of status does not reset or rewrite any of them.
 *
 * ── ESTABLISHING AND ENDING ──────────────────────────────────────────────────
 * Establishing (Dating, Dating Exclusive, Engaged, Married) sets the applicable designation for
 * the people chosen, and never downgrades an already stronger one — a marriage is not reduced to
 * dating because a weaker status was selected.
 *
 * Ending (Single, Single Dating, Divorced / Separated) marks the applicable tie as ended: the
 * former designation is kept on the record, the tie is marked with when it ended, and the
 * designation becomes an ex rather than being deleted. Relationship history is preserved — a
 * status change never erases what came before.
 */

const STATUSES = new Set([
  'single', 'single_dating', 'dating', 'dating_exclusive', 'engaged', 'married', 'divorced_separated',
]);

/** The designations that describe a current committed relationship. */
const COMMITTED = new Set(['dating', 'dating_exclusive', 'engaged', 'married']);
const ENDING = new Set(['single', 'single_dating', 'divorced_separated']);

/** The designation written for each establishing status. */
const TARGET_DESIGNATION = {
  dating: 'dating',
  dating_exclusive: 'dating exclusive',
  engaged: 'engaged',
  married: 'spouse',
};

/** Designations that already establish a committed relationship. */
const COMMITTED_TYPES = new Set([
  'dating', 'dating exclusive', 'partner', 'boyfriend', 'girlfriend', 'significant other',
  'life partner', 'domestic partner', 'romantic partner',
  'engaged', 'fiance', 'fiancee', 'fiancé', 'fiancée',
  'spouse', 'husband', 'wife', 'married', 'married partner',
]);

/** Designations that establish a marriage or an engagement. */
const MARRIAGE_OR_ENGAGEMENT = new Set([
  'engaged', 'fiance', 'fiancee', 'fiancé', 'fiancée',
  'spouse', 'husband', 'wife', 'married', 'married partner',
]);

const norm = (value) => String(value || '').trim().toLowerCase();

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(() => null);
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const characterId = String(body?.character_id || '').trim();
    const status = String(body?.status || '').trim();
    const source = body?.source === 'character' ? 'character' : 'user';
    const requestedIds = Array.isArray(body?.associated_character_ids)
      ? [...new Set(body.associated_character_ids.filter((id) => typeof id === 'string' && id.trim()))]
      : [];

    if (!characterId) return Response.json({ error: 'A character is required.' }, { status: 400 });
    if (!STATUSES.has(status)) return Response.json({ error: 'That Relationship Status is not one of the established statuses.' }, { status: 400 });

    const db = base44.asServiceRole;

    // ── OWNERSHIP ─────────────────────────────────────────────────────────────
    // The status belongs to the account that owns the character. Another account's character is
    // never editable through this pathway.
    const found = await db.entities.Character.filter({ id: characterId }, null, 1).catch(() => []);
    const character = found?.[0] || null;
    if (!character) return Response.json({ error: 'Character not found.' }, { status: 404 });
    if (character.owner_email !== user.email) {
      return Response.json({
        error: 'You can only change the Relationship Status of a character on your own account.',
        reason: 'not_character_owner',
      }, { status: 403 });
    }

    const now = new Date().toISOString();

    // ── THE PEOPLE THIS STATUS IS ABOUT ───────────────────────────────────────
    // Resolved by character id. A name alone never associates anyone.
    const people = [];
    for (const id of requestedIds.filter((id) => id !== characterId)) {
      const rows = await db.entities.Character.filter({ id }, null, 1).catch(() => []);
      const person = rows?.[0];
      if (person && person.status !== 'deleted' && person.status !== 'soft_deleted' && person.status !== 'merged') {
        people.push(person);
      }
    }

    const existingRows = await db.entities.CharacterRelationshipStatus
      .filter({ character_id: characterId, owner_email: user.email }, null, 1)
      .catch(() => []);
    const existing = existingRows?.[0] || null;

    let relationships = Array.isArray(character.fictional_relationships) ? [...character.fictional_relationships] : [];
    const familyMembers = Array.isArray(character.family_members) ? [...character.family_members] : [];
    let recordsChanged = false;

    // What the character's own records already establish, so ending works even for a marriage
    // that was recorded without ever passing through this control.
    const recordsShowCommitment =
      relationships.some((rel) => COMMITTED_TYPES.has(norm(rel?.relationship_type))) ||
      familyMembers.some((member) => ['spouse', 'engaged', 'significant other'].includes(norm(member?.relationship_type)));
    const previousStatus = existing?.status || (recordsShowCommitment ? 'records' : 'single');
    const shouldEnd = ENDING.has(status) && (COMMITTED.has(previousStatus) || recordsShowCommitment);

    // ── ESTABLISHING ──────────────────────────────────────────────────────────
    if (COMMITTED.has(status) && people.length > 0) {
      const designation = TARGET_DESIGNATION[status];

      for (const person of people) {
        const index = relationships.findIndex((rel) => rel?.related_character_id === person.id);

        if (index === -1) {
          // The person becomes part of this character's world. No meter is invented: the
          // relationship's own levels stay where the existing systems put them.
          relationships = [...relationships, {
            person_name: person.name,
            related_character_id: person.id,
            relationship_type: designation,
            source: 'relationship_status',
            detected_at: now,
            romantic_status_set_at: now,
          }];
          recordsChanged = true;
        } else {
          const current = relationships[index];
          const currentType = norm(current.relationship_type);
          // A marriage or engagement is never reduced to a weaker status.
          const strongerAlready = MARRIAGE_OR_ENGAGEMENT.has(currentType) && !MARRIAGE_OR_ENGAGEMENT.has(designation);
          if (!strongerAlready && currentType !== designation) {
            relationships = relationships.map((rel, i) => (i === index
              ? {
                ...rel,
                former_relationship_type: rel.former_relationship_type || (currentType ? rel.relationship_type : undefined),
                relationship_type: designation,
                romantic_status_ended_at: null,
                romantic_status_set_at: now,
              }
              : rel));
            recordsChanged = true;
          } else if (current.romantic_status_ended_at != null) {
            relationships = relationships.map((rel, i) => (i === index ? { ...rel, romantic_status_ended_at: null, romantic_status_set_at: now } : rel));
            recordsChanged = true;
          }
        }

        // An engagement or marriage is recorded in the Family Member list as well, so the two
        // sources never tell different stories. A dating relationship is not a family tie.
        if (status === 'engaged' || status === 'married') {
          const familyDesignation = status === 'married' ? 'spouse' : 'engaged';
          const memberIndex = familyMembers.findIndex(
            (member) => member?._linked_character_id === person.id
              || (person.name && norm(member?.name) === norm(person.name)),
          );

          if (memberIndex === -1) {
            familyMembers.push({
              _member_id: `fm_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
              name: person.name,
              relationship_type: familyDesignation,
              _linked_character_id: person.id,
              added_by: 'relationship_status',
              romantic_status_set_at: now,
            });
            recordsChanged = true;
          } else {
            const member = familyMembers[memberIndex];
            const memberType = norm(member.relationship_type);
            const keepStronger = memberType === 'spouse' && familyDesignation === 'engaged';
            if (!keepStronger && (memberType !== familyDesignation || member.romantic_status_ended_at != null)) {
              familyMembers[memberIndex] = {
                ...member,
                relationship_type: familyDesignation,
                romantic_status_ended_at: null,
                romantic_status_set_at: now,
              };
              recordsChanged = true;
            }
          }
        }
      }
    }

    // ── ENDING ────────────────────────────────────────────────────────────────
    const endedPeople = [];
    if (shouldEnd) {
      const storedIds = Array.isArray(existing?.associated_character_ids) ? existing.associated_character_ids : [];
      const releaseIds = [...new Set([
        ...requestedIds,
        ...storedIds,
        ...relationships
          .filter((rel) => COMMITTED_TYPES.has(norm(rel?.relationship_type)) && rel?.related_character_id)
          .map((rel) => rel.related_character_id),
      ])].filter((id) => id && id !== characterId);

      for (const personId of releaseIds) {
        const index = relationships.findIndex((rel) => rel?.related_character_id === personId);
        if (index !== -1) {
          const current = relationships[index];
          const currentType = norm(current.relationship_type);
          if (COMMITTED_TYPES.has(currentType) && current.romantic_status_ended_at == null) {
            relationships = relationships.map((rel, i) => (i === index
              ? {
                ...rel,
                // The designation that just ended is kept: the history is not erased.
                former_relationship_type: rel.relationship_type,
                relationship_type: 'ex',
                romantic_status_ended_at: now,
              }
              : rel));
            recordsChanged = true;
            endedPeople.push({ character_id: personId, former_designation: current.relationship_type });
          }
        }

        const memberIndex = familyMembers.findIndex((member) => member?._linked_character_id === personId);
        if (memberIndex !== -1) {
          const member = familyMembers[memberIndex];
          const memberType = norm(member.relationship_type);
          if (['spouse', 'engaged'].includes(memberType) && member.romantic_status_ended_at == null) {
            familyMembers[memberIndex] = {
              ...member,
              former_relationship_type: member.former_relationship_type || member.relationship_type,
              relationship_type: 'ex-spouse',
              romantic_status_ended_at: now,
            };
            recordsChanged = true;
          }
        }
      }
    }

    // ── ONE WRITE FOR THE CHARACTER'S OWN RECORDS ─────────────────────────────
    if (recordsChanged) {
      await db.entities.Character.update(characterId, {
        fictional_relationships: relationships,
        family_members: familyMembers,
      });
    }

    // ── THE ESTABLISHED STATUS ────────────────────────────────────────────────
    const associatedIds = people.map((person) => person.id);
    const statusChanged = !existing
      || existing.status !== status
      || JSON.stringify(existing.associated_character_ids || []) !== JSON.stringify(associatedIds);

    const history = Array.isArray(existing?.history) ? [...existing.history] : [];
    if (existing && statusChanged) {
      history.push({
        status: existing.status || null,
        associated_character_ids: existing.associated_character_ids || [],
        at: now,
        source: existing.status_source || 'user',
        changed_by: user.email,
      });
    }

    const payload = {
      character_id: characterId,
      owner_email: user.email,
      status,
      associated_character_ids: associatedIds,
      status_source: source,
      set_at: now,
      history: history.slice(-40),
    };

    const record = existing
      ? await db.entities.CharacterRelationshipStatus.update(existing.id, payload)
      : await db.entities.CharacterRelationshipStatus.create(payload);

    return Response.json({
      success: true,
      status,
      record,
      associated_character_ids: associatedIds,
      ended: endedPeople,
      established: COMMITTED.has(status) ? associatedIds : [],
      records_updated: recordsChanged,
      changed_at: now,
    });
  } catch (error) {
    console.error('[setCharacterRelationshipStatus]', error?.message);
    return Response.json({ error: error?.message || 'The Relationship Status could not be changed.' }, { status: 500 });
  }
});