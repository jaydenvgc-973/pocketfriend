/**
 * sendInstitutionalNotification
 *
 * A hospital, jail or prison tells ONE person that someone is in its care, through the
 * existing World Phone. The institution itself is the sender — no employee is required, no
 * employee has to be on duty, and no artificial character is created to stand in for it.
 *
 * WHAT THIS IS NOT
 *   • not a conversation: the message is one-way, it starts no conversational beat and
 *     consumes none, and nothing generates a reply
 *   • not a relationship: no personal contact connection is created between anyone
 *   • not an awareness system: exactly one person is told, and only that person learns it
 *
 * ONE MESSAGE PER OCCURRENCE — AND ONLY PER OCCURRENCE.
 * The caller states which stay the message belongs to (`stay_started_at`, the moment the
 * admission or custody began). A repeat processing of that same stay carries the same value
 * and finds the delivery that already happened, so no second message is sent. A genuinely
 * new admission or custody — including a later one at the same institution — carries a new
 * value and is eligible for its own message.
 *
 * The stay is verified against the character's own authoritative state before anything is
 * sent: a message is only ever sent about a stay that is actually in force at the institution
 * named. Nothing is fabricated — no diagnosis, charge, circumstance or sentence.
 */
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

const norm = (v) => String(v || '').trim().toLowerCase();

/**
 * ADULT, BY BIRTH DATE ONLY.
 * A character with no birth date recorded is an adult. When a birth date exists, the actual
 * birth date decides it. A relationship title has nothing to do with anyone's age.
 */
function isAdult(record) {
  const birthday = record?.birthday;
  if (!birthday) return true;
  const born = new Date(`${String(birthday).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(born.getTime())) return true;
  const now = new Date();
  let age = now.getFullYear() - born.getFullYear();
  const monthDiff = now.getMonth() - born.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < born.getDate())) age -= 1;
  // OVER eighteen: a character who is exactly 18 does not qualify.
  return age > 18;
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
    if (occurrenceType === 'hospitalization') {
      if (character.resolved_presence_status !== 'hospitalized') {
        return Response.json({ success: false, reason: 'not_currently_hospitalized' });
      }
      const atThisPlace = character.resolved_current_location_id === institution.id
        || norm(character.resolved_current_location_name) === norm(institution.name);
      if (!atThisPlace) return Response.json({ success: false, reason: 'not_at_this_institution' });
    } else {
      if (character.is_jailed !== true) return Response.json({ success: false, reason: 'not_currently_incarcerated' });
      const facilityId = character.incarceration_facility_id || character.resolved_current_location_id;
      if (facilityId && facilityId !== institution.id) {
        return Response.json({ success: false, reason: 'held_at_a_different_facility' });
      }
    }

    // ── WHICH OCCURRENCE THIS MESSAGE BELONGS TO ──────────────────────────────
    // The caller knows when the stay began, because it is the caller that commits it. Custody
    // also records its own start on the character, which is used when the caller states none.
    const stayStartedAt = body.stay_started_at
      || (occurrenceType === 'incarceration' ? character.jailed_at : null)
      || null;

    // ── ONE MESSAGE FOR THAT OCCURRENCE, AND NO SECOND ONE ────────────────────
    // Matched on the stay itself: the same admission or custody can never be announced
    // twice, while a later, separate stay is a different occurrence and stays eligible.
    const ledger = await base44.asServiceRole.entities.InstitutionalNotification
      .filter({ character_id: character.id }, '-delivered_at', 50)
      .catch(() => []);
    const alreadySent = (ledger || []).find((n) => n.institution_location_id === institution.id
      && n.occurrence_type === occurrenceType
      && (stayStartedAt
        ? String(n.stay_started_at || '') === String(stayStartedAt)
        // No stated start: the continuous stay that is already recorded is the same occurrence.
        : true));
    if (alreadySent) {
      return Response.json({ success: true, already_delivered: true, notification: alreadySent });
    }

    // ── WHO IS TOLD: THE FIRST ADULT FAMILY MEMBER, OTHERWISE THE HIGHEST EXISTING LEVEL ──
    let recipient = null;
    let basis = null;

    // The existing family list, in its own order. The first adult found is the recipient and
    // the search stops there — no closeness, title, level or suitability is weighed.
    const family = Array.isArray(character.family_members) ? character.family_members : [];
    for (const member of family) {
      const id = familyCharacterId(member);
      if (!id || id === character.id) continue;
      const record = await base44.asServiceRole.entities.Character.get(id).catch(() => null);
      if (!record || record.life_status === 'deceased') continue;
      if (!isAdult(record)) continue;
      recipient = record;
      basis = 'family_member';
      break;
    }

    if (!recipient) {
      // The relationship levels the app already keeps for this character — cross-account
      // people included, since the relationship itself points at their real record. No
      // minimum: whatever is highest is the highest that exists.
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

    // One thread with this institution per person: a later stay's message joins the same
    // thread instead of creating a second one, so the recipient always has one place where
    // institutions have told them something.
    const existingThread = await base44.asServiceRole.entities.Conversation
      .filter({ shared_conversation_key: sharedKey }, null, 5)
      .catch(() => []);
    const conversation = existingThread?.[0]
      ? await base44.asServiceRole.entities.Conversation.update(existingThread[0].id, {
        last_message_preview: content.slice(0, 140),
        last_message_date: nowIso,
      }).catch(() => existingThread[0])
      : await base44.asServiceRole.entities.Conversation.create({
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
      // Delivered on the World Phone channel, so it reaches the recipient's own World Phone
      // and their existing message awareness exactly like anything else they were sent.
      channel: 'world_phone',
      content,
      is_read: false,
      owner_email: recipientOwner,
    });

    // The record of who was actually told, and of which stay it belongs to.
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