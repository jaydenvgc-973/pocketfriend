/**
 * participantNameKey — the Name Reference Key block for selected participants.
 *
 * Inlined here (Deno sandbox) and duplicated in regenerateImageWithReason, exactly as before.
 * user_id = user.id (platform entity ID, not email). Users are included only via runtime
 * visual-subject evidence.
 */
export function buildParticipantNameReferenceKeyBlock(participants) {
  if (!participants || participants.length === 0) return '';
  const lines = [];
  lines.push(`[NAME REFERENCE KEY — SELECTED PARTICIPANTS]`);
  lines.push(`Every name in the scene prompt maps to exactly one visual identity bundle below.`);
  lines.push(`Do NOT infer any appearance, gender, outfit, or body from a name alone.`);
  lines.push(`Do NOT assign any subject's attributes to a different subject.`);
  lines.push(`The unique ID below — never the name — determines whose face, appearance, clothing and accessories belong to this participant.`);
  lines.push(``);
  // A prompt name must identify exactly ONE person. When two participants share the same
  // first name, that single word would map to two identities — and the picture would then be
  // free to give either one's face or clothing to the other. Those people are named in full.
  const _firstCounts = new Map();
  for (const p of participants) {
    const first = (p.display_name || '').split(/\s+/)[0];
    _firstCounts.set(first, (_firstCounts.get(first) || 0) + 1);
  }
  for (const p of participants) {
    const displayName = p.display_name || 'Unknown';
    const first = displayName.split(/\s+/)[0];
    const promptName = (_firstCounts.get(first) || 0) > 1 ? displayName : (p.matched_prompt_name || first);
    if (p.participant_type === 'user') {
      const userIdValue = p.user_id || 'authenticated_user';
      lines.push(`"${promptName}" = ${displayName} (User ID: ${userIdValue}) — use their visual identity references`);
    } else {
      const charIdValue = p.character_id || 'character';
      lines.push(`"${promptName}" = ${displayName} (Character ID: ${charIdValue}) — use their visual identity references`);
    }
  }
  lines.push(`[END NAME REFERENCE KEY]`);
  return `\n════════════════════════════════════════════════════════════\n${lines.join('\n')}\n════════════════════════════════════════════════════════════\n`;
}