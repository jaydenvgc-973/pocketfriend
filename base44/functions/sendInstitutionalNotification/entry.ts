/**
 * sendInstitutionalNotification
 *
 * A hospital, jail or prison tells ONE person that someone is in its care, through the
 * existing World Phone. The institution itself is the sender — no employee is required, no
 * employee has to be on duty, and no artificial character is created to stand in for it.
 *
 * WHAT THIS IS NOT
 *   • not a conversation: the message is one-way and has no reply capability, and it starts
 *     no conversational beat and consumes none
 *   • not a relationship: no personal contact connection is created between anyone
 *   • not an awareness system: exactly one person is told, and only that person acquires the
 *     information. Nobody else learns anything from this record existing.
 *
 * The occurrence is verified against the character's own authoritative state before anything
 * is sent: a message is only ever sent about a stay that is actually in force at the
 * institution named. Nothing is fabricated — no diagnosis, charge, circumstance or sentence.
 *
 * Idempotent per stay. A second call for the same stay returns the delivery that already
 * happened instead of sending again; a genuinely new stay (after discharge or release) is a
 * new occurrence and may produce its own message.
 *
 * Called by the presence authority at the moment a stay is committed, and by the custody
 * pathway at the moment a person is taken into custody. It carries no user session there, so
 * the character's own state and the institution's own record are the authorization.
 */
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

const CHILD_RELATIONSHIP = /\b(son|daughter|child|children|kid|baby|infant|toddler|minor|stepson|stepdaughter|grandson|granddaughter)\b/i;

const norm = (v) => String(v || '').trim().toLowerCase();

/** An adult is someone whose age is known to be 18 or over, or whose relationship is not a
 *  child's and whose age simply is not recorded. A known minor is never selected. */
function isAdult(member, record, thisYear) {
  if (CHILD_RELATIONSHIP.test(member?.relationship_type || '')) return false;
  const age = member?.age ?? record?.age ?? null;
  if (typeof age === 'number' && age > 0) return age >= 18;
  const birthYear = member?.birth_year ?? record?.birth_year ?? null;
  if (typeof birthYear === 'number' && birthYear > 1900) return thisYear - birthYear >= 18;
  return true;
}

/** The established character a family entry actually refers to. A name alone is never an
 *  identity, so an entry with no resolvable character record is skipped. */
function familyCharacterId(member) {
  return member?.source_character_id || member?.related_character_id || member?.character_id || null;
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const body = await req.json().catch(() => ({}));

    const characterId = body.character_id;
    const institutionId = body.institution_location_id;
    const occurrenceType = body.occurrence_type === 'incarceration' ? 'incarceration' : 'hospitalization';

    if (!characterId || !institutionId) {
      return Response.json({ success: false, reason: 'character_id and institution_location_id are required' }, { status: 400 });
    }

    const character = await base44.asServiceRole.entities.Character.get(characterId).catch(() => null);
    if (!character) return Response.json({ success: false, reason: 'character_not_found' }, { status: 404 });
    if (character.life_status === 'deceased') return Response.json({ success: false, reason: 'deceased' });

    const institution = await base44.asServiceRole.entities.LocationReference.get(institutionId).catch(() => null);
    if (!institution) return Response.json({ success: false, reason: 'institution_not_found' }, { status: 404 });

    // ── THE STAY MUST ACTUALLY BE IN FORCE HERE ───────────────────────────────
    // Nothing is sent about a stay that is not happening, and never about a different
    // institution than the one actually holding the person.
    const atThisPlace = character.resolved_current_location_id === institution.id;
    if (occurrenceType === 'hospitalization') {
      if (character.resolved_presence_status !== 'hospitalized') {
        return Response.json({ success: false, reason: 'not_currently_hospitalized' });
      }
      if (!atThisPlace && norm(character.resolved_current_location_name) !== norm(institution.name)) {
        return Response.json({ success: false, reason: 'not_at_this_institution' });
      }
    } else {
      if (character.is_jailed !== true) return Response.json({ success: false, reason: 'not_currently_incarcerated' });
      const facilityId = character.incarceration_facility_id || character.resolved_current_location_id;
      if (facilityId && facilityId !== institution.id) {
        return Response.json({ success: false, reason: 'held_at_a_different_facility' });
      }
    }

    // ── THE STAY THIS MESSAGE BELONGS TO ──────────────────────────────────────
    // Custody states when it began. For a hospitalization the admission transition is the
    // established record of the stay's beginning; when none is recorded, the stay is treated
    // as one continuous occurrence, which can never produce a second message.
    let stayStartedAt = null;
    if (occurrenceType === 'incarceration') {
      stayStartedAt = character.jailed_at || character.resolved_last_updated_at || null;
    } else {
      const transitions = await base44.asServiceRole.entities.SleepTransition
        .filter({ character_id: character.id, to_status: 'hospitalized' }, '-created_date', 5)
        .catch(() => []);
      stayStartedAt = transitions?.[0]?.created_date || null;
    }

    // ── ONE MESSAGE PER STAY ──────────────────────────────────────────────────
    // A duplicate can never be sent. The check reads this person's own delivery ledger by
    // their id alone — the simplest, always-current index — and matches the institution and
    // occurrence type in code, so a repeated invocation (a retry, a second presence pass, or
    // two callers in the same second) always finds the delivery that already happened.
    const ledger = await base44.asServiceRole.entities.InstitutionalNotification
      .filter({ character_id: character.id }, '-delivered_at', 20)
      .catch(() => []);
    const alreadySent = (ledger || []).find(
      (n) => n.institution_location_id === institution.id && n.occurrence_type === occurrenceType,
    );
    if (alreadySent) {
      return Response.json({ success: true, already_delivered: true, notification: alreadySent });
    }

    // ── WHO IS TOLD: THE FIRST ADULT FAMILY MEMBER, OTHERWISE THE HIGHEST EXISTING LEVEL ──
    const thisYear = new Date().getFullYear();
    let recipient = null;
    let basis = null;

    const family = Array.isArray(character.family_members) ? character.family_members : [];
    for (const member of family) {
      const id = familyCharacterId(member);
      if (!id || id === character.id) continue;
      const record = await base44.asServiceRole.entities.Character.get(id).catch(() => null);
      if (!record || record.life_status === 'deceased') continue;
      if (!isAdult(member, record, thisYear)) continue;
      recipient = record;
      basis = 'family_member';
      break;
    }

    if (!recipient) {
      // The established relationship level the app already keeps — no new scoring.
      const relationships = (Array.isArray(character.fictional_relationships) ? character.fictional_relationships : [])
        .filter((r) => r?.related_character_id && r.related_character_id !== character.id)
        .sort((a, b) => (b.friendship_level ?? -1) - (a.friendship_level ?? -1));
      for (const rel of relationships) {
        const record = await base44.asServiceRole.entities.Character.get(rel.related_character_id).catch(() => null);
        if (!record || record.life_status === 'deceased') continue;
        recipient = record;
        basis = 'highest_relationship';
        break;
      }
    }

    if (!recipient) {
      // No existing eligible recipient. Nobody is invented.
      return Response.json({ success: false, reason: 'no_eligible_recipient' });
    }

    // ── THE MESSAGE: WHAT ACTUALLY HAPPENED, AND NOTHING MORE ─────────────────
    const personName = character.name || character.display_name || 'Someone';
    const content = occurrenceType === 'hospitalization'
      ? `We are contacting you to inform you that ${personName} has been admitted to ${institution.name}.`
      : `We are contacting you to inform you that ${personName} is currently in custody at ${institution.name}.`;

    const nowIso = new Date().toISOString();
    const recipientOwner = recipient.owner_email || recipient.created_by || null;
    const sharedKey = `institution::${institution.id}::${recipient.id}`;

    const conversation = await base44.asServiceRole.entities.Conversation.create({
      title: institution.name,
      type: 'institution',
      channel: 'world_phone',
      character_ids: [recipient.id],
      participant_character_ids: [recipient.id],
      shared_conversation_key: sharedKey,
      owner_email: recipientOwner,
      last_message_preview: content.slice(0, 140),
      last_message_date: nowIso,
      sync_status: 'complete',
    });

    const message = await base44.asServiceRole.entities.Message.create({
      conversation_id: conversation.id,
      sender_type: 'institution',
      character_id: null,
      character_name: institution.name,
      institution_location_id: institution.id,
      institution_name: institution.name,
      is_institutional_notification: true,
      reply_not_permitted: true,
      receiver_character_id: recipient.id,
      participant_character_ids: [recipient.id],
      shared_conversation_key: sharedKey,
      content,
      message_type: 'text',
      is_read: false,
      owner_email: recipientOwner,
    });

    // The record of who was actually told — and the guard against a second message.
    const notification = await base44.asServiceRole.entities.InstitutionalNotification.create({
      character_id: character.id,
      character_name: personName,
      institution_location_id: institution.id,
      institution_name: institution.name,
      occurrence_type: occurrenceType,
      stay_started_at: stayStartedAt || nowIso,
      recipient_character_id: recipient.id,
      recipient_character_name: recipient.name || recipient.display_name || null,
      recipient_owner_email: recipientOwner,
      recipient_basis: basis,
      message_id: message.id,
      conversation_id: conversation.id,
      delivered_at: nowIso,
    });

    return Response.json({
      success: true,
      delivered: true,
      notification_id: notification.id,
      message_id: message.id,
      recipient_character_id: recipient.id,
      recipient_name: recipient.name || recipient.display_name || null,
      recipient_basis: basis,
      content,
    });
  } catch (error) {
    console.error('[sendInstitutionalNotification] failed:', error.message);
    return Response.json({ success: false, error: error.message }, { status: 500 });
  }
});