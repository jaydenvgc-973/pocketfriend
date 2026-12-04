/**
 * transitionNarrative — the narrative emitted for an obligated life-state transition.
 *
 * Extracted from the presence authority unchanged in behaviour: it is still called only at
 * the sole canonical commit point, still fires only on an accepted disposition that is a
 * real state change, and still writes one message into the character's direct conversation.
 *
 * THE ESTABLISHMENT IS WHERE THE WORK HAPPENS; THE BUILDING IS ONLY ITS ADDRESS.
 * A work arrival names the business the character actually reported to (carried on the
 * committed result), never the property it operates inside. The property is only used when
 * no business inside it employs the character.
 */
export async function emitObligatedTransitionNarrative(base44, character, committed_result, ownerEmail, etTime) {
  const oldStatus = character.resolved_presence_status || '';
  const newStatus = committed_result.resolved_presence_status || '';
  const newLocType = committed_result.resolved_location_type || '';
  const newLocName = committed_result.resolved_current_location_name || '';
  const newReason = committed_result.resolved_source_reason || '';
  const charName = character.name || character.display_name || 'Character';
  // The committed workplace of this arrival — the space the character is actually in.
  const workplaceName = (committed_result.resolved_workplace_name || '').trim() || null;

  // No transition — nothing to narrate
  if (oldStatus === newStatus) return;

  let narrativeText = null;

  // 1. Work arrival: old != at_work → new == at_work (location type must be work or rabbit_hole)
  if (oldStatus !== 'at_work' && newStatus === 'at_work' && (newLocType === 'work' || newLocType === 'rabbit_hole')) {
    // A notification never claims a specific workplace unless the committed presence
    // carries it — the building is never substituted for the business.
    if (workplaceName) {
      narrativeText = `${charName} is at work at ${workplaceName}.`;
    } else {
      narrativeText = newLocName && newLocName !== 'Work'
        ? `${charName} is at work at ${newLocName}.`
        : `${charName} is at work.`;
    }
  }
  // 2. Work return: old == at_work → new == home (reason must indicate work_end)
  else if (oldStatus === 'at_work' && newStatus === 'home' && (newReason === 'work_end' || newReason.includes('work_end'))) {
    narrativeText = `${charName} has returned home from work.`;
  }
  // 3. School arrival: old != at_school → new == at_school (location type must be school)
  else if (oldStatus !== 'at_school' && newStatus === 'at_school' && newLocType === 'school') {
    narrativeText = newLocName && newLocName !== 'School'
      ? `${charName} has gone to school at ${newLocName}.`
      : `${charName} has gone to school.`;
  }
  // 4. School return: old == at_school → new == home (reason must indicate school end)
  else if (oldStatus === 'at_school' && newStatus === 'home' && (newReason === 'school_end' || newReason.includes('school_end'))) {
    narrativeText = `${charName} has returned home from school.`;
  }
  // 5. Hospitalization: old != hospitalized → new == hospitalized (location type must be medical)
  else if (oldStatus !== 'hospitalized' && newStatus === 'hospitalized' && newLocType === 'medical') {
    narrativeText = newLocName && newLocName !== 'Hospital'
      ? `${charName} has been hospitalized at ${newLocName}.`
      : `${charName} has been hospitalized.`;
  }
  // 6. Hospital return: old == hospitalized → new == home
  else if (oldStatus === 'hospitalized' && newStatus === 'home') {
    narrativeText = `${charName} has returned home from being hospitalized.`;
  }

  if (!narrativeText) return false;

  // Find or create the character's direct conversation
  let convoId = null;
  try {
    const convos = await base44.asServiceRole.entities.Conversation.filter(
      { owner_email: ownerEmail, type: 'direct', character_ids: character.id },
      '-last_message_date', 10
    );
    const directConvo = convos.find(c => {
      const ids = Array.isArray(c.character_ids) ? c.character_ids : [];
      // A World Phone / Story Event thread is not the character's own chat, even when it is
      // `direct`-typed and carries only this character's id.
      if (c.channel && c.channel !== 'direct' && c.channel !== 'text' && c.channel !== 'phone') return false;
      return ids.length === 1 && ids[0] === character.id && !c.shared_conversation_key;
    });
    if (directConvo) convoId = directConvo.id;
  } catch (_) {}

  if (!convoId) {
    try {
      const newConvo = await base44.asServiceRole.entities.Conversation.create({
        title: `direct with ${charName}`,
        type: 'direct',
        character_ids: [character.id],
        owner_email: ownerEmail,
      });
      convoId = newConvo.id;
    } catch (_) { return false; }
  }

  // ONE TRANSITION, ONE NOTIFICATION.
  // Two pathways can reach this commit point for the SAME real transition: the boundary
  // enforcement, and the entity-triggered re-arm that enforcement itself causes. Identity
  // is the committed transition itself — the character, the states involved, the place,
  // and the instant the presence authority wrote when it committed. The same commit
  // reaching here twice carries the same identity and notifies once; a genuinely later
  // transition carries a new instant and notifies again. No elapsed-time window is used,
  // so leaving, coming back for something and leaving again are three separate events.
  // This guards the WRITE, so no second notification is ever generated.
  let occurrenceKey: string | null = null;
  try {
    const fresh = await base44.asServiceRole.entities.Character.get(character.id);
    const committedAt = fresh?.resolved_last_updated_at || fresh?.last_arrived_time || null;
    if (committedAt) {
      occurrenceKey = `transition|${character.id}|${oldStatus}>${newStatus}|${newLocName}|${committedAt}`;
      const already = await base44.asServiceRole.entities.Message.filter(
        { conversation_id: convoId, idempotency_key: occurrenceKey }, null, 1
      );
      if (already?.length) {
        console.log(`[transitionNarrative] ⏭️ This committed transition is already notified — no second notification for ${charName}`);
        return false;
      }
    }
  } catch (_) { /* the notification is never blocked by the guard itself */ }

  // Save the narrative as a system message. It is routine narration, not an incoming
  // communication awaiting a reply, so it is stamped as such and never raises a badge.
  await base44.asServiceRole.entities.Message.create({
    conversation_id: convoId,
    sender_type: 'character',
    character_id: character.id,
    character_name: charName,
    content: narrativeText,
    // OBLIGATED-LOCATION NARRATIVE TIMESTAMP — the actual instant. etTime is a
    // "fake-UTC" Date carrying Eastern components for schedule evaluation, so its
    // toISOString() must never be stored as a real timestamp. DST-safe, no fixed offset.
    timestamp: new Date().toISOString(),
    is_narrative: true,
    channel: 'scene',
    ...(occurrenceKey ? { idempotency_key: occurrenceKey } : {}),
  });
  return true;
}