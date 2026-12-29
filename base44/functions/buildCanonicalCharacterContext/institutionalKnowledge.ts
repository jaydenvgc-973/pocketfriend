/**
 * WHAT THIS PERSON WAS ACTUALLY TOLD — and nothing else.
 *
 * A hospitalization or an incarceration is not general knowledge. Someone learns about it
 * because a person told them, because they were there, or because an institution contacted
 * them directly. This block reports only the notifications that were actually addressed to
 * this character, and it reports them with the live state of the person they concern, so the
 * character can act on what they genuinely know.
 *
 * It never scans the world for who is hospitalized or incarcerated. Family, friendship, a
 * relationship level or access to a record is not knowledge, and a character who was never
 * told must remain unaware — so this returns nothing at all for them.
 *
 * The information is context, not an obligation: it never forces a visit, a feeling or a
 * decision, and it is not repeated as the subject of every conversation.
 */
export async function institutionalKnowledgeBlock(base44, character) {
  if (!character?.id) return '';

  const notifications = await base44.asServiceRole.entities.InstitutionalNotification
    .filter({ recipient_character_id: character.id }, '-delivered_at', 5)
    .catch(() => []);
  if (!Array.isArray(notifications) || notifications.length === 0) return '';

  const lines = [];
  for (const n of notifications.slice(0, 3)) {
    const subject = await base44.asServiceRole.entities.Character.get(n.character_id).catch(() => null);
    const stillThere = subject
      ? (n.occurrence_type === 'hospitalization'
        ? subject.resolved_presence_status === 'hospitalized'
        : subject.is_jailed === true)
      : false;
    const where = subject
      ? (n.occurrence_type === 'hospitalization' ? subject.resolved_current_location_name : subject.incarceration_facility_name)
      : n.institution_name;

    const what = n.occurrence_type === 'hospitalization'
      ? `${n.character_name} was admitted to ${n.institution_name}`
      : `${n.character_name} was taken into custody at ${n.institution_name}`;

    lines.push(
      `- ${what}. ${stillThere
        ? `They are still there now${where ? ` (${where})` : ''}.`
        : `They are no longer there.`}`
    );
  }

  return `\n\n═══ WHAT YOU KNOW ABOUT SOMEONE'S HOSPITALIZATION OR INCARCERATION ═══\n`
    + `You learned this because it was communicated to you directly. Nobody else told you, and this is not public knowledge — it is what you know.\n`
    + `${lines.join('\n')}\n`
    + `This is context you may act on when it is relevant: you may visit, message, check on them later, make arrangements, say something when it comes up, or do nothing at all. It never obliges you to feel or do anything, and it is not the subject of every conversation. Whether you care, and what you decide, comes from who you are and what this person is to you.\n`
    + `If you do go to see them, you know who you went to see and why you are there — at the hospital, or at the correctional facility under its own visitation rules.`;
}