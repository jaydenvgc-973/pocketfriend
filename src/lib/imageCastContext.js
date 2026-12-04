/**
 * imageCastContext
 *
 * Two small pieces of the existing image pipeline, kept here so Chat stays readable:
 *
 *  resolveExplicitCast — when the caller already knows who is in the image (Instant Image
 *  resolves the character, the user only when physically in the same moment, and the people
 *  at that location by ID before describing the scene), those identities ARE the cast. They
 *  are never re-inferred from the wording of the description, which is how a known
 *  participant could be dropped or replaced by a generic subject.
 *
 *  buildImageCastContext — records that cast on the image's own generation_context so
 *  recovery, Regenerate Image and Why Regenerate read the SAME people instead of guessing
 *  them again. The shape is the one the existing regeneration path already writes and reads
 *  (subjects / selectedPeople), so no second identity format is introduced.
 */
export function resolveExplicitCast({ participants, character, characterId, roster = [], charRefs = [] }) {
  if (!Array.isArray(participants) || participants.length === 0) return null;

  const charParts = participants.filter(p => p.type === 'character' && p.id);
  const hasUser = participants.some(p => p.type === 'user');
  const primaryCharId = charParts.find(p => p.id === characterId)?.id || charParts[0]?.id || characterId;
  const primaryRecord = primaryCharId === characterId ? character : roster.find(c => c?.id === primaryCharId);

  const resolvedCharacterId = primaryCharId;
  const resolvedAdditionalCharacterIds = charParts.filter(p => p.id !== primaryCharId).map(p => p.id).slice(0, 4);
  const resolvedCharRefs = [primaryRecord?.avatar_url, primaryRecord?.image_avatar_url].filter(Boolean).slice(0, 1);
  const resolvedSubjectType = hasUser ? 'joint' : 'character';

  const subjectResult = {
    // 'user_participant' means the USER IS THE SOLE VISUAL SUBJECT, so it requires that the
    // cast contains no character at all. Testing the additional-character list instead made a
    // character + user cast read as user-only — the character is the primary subject there, not
    // an additional one — and the caller then cleared that character and locked the user alone.
    resolutionState: hasUser && charParts.length === 0 ? 'user_participant' : 'resolved',
    includeSender: true,
    userIsVisualSubject: hasUser,
    additionalCharacterIds: resolvedAdditionalCharacterIds,
  };

  console.log(`[Chat] Image subject: EXPLICIT participants | primary="${primaryRecord?.name || primaryCharId}" | additional=[${resolvedAdditionalCharacterIds.join(',')}] | user=${hasUser}`);

  return { resolvedCharacterId, resolvedAdditionalCharacterIds, resolvedCharRefs, resolvedSubjectType, subjectResult };
}

export function buildImageCastContext({
  resolvedCharacterId = null,
  senderCharacterId = null,
  character = null,
  roster = [],
  additionalCharacterIds = [],
  charRefs = [],
  userRefImages = [],
  userIsVisualSubject = false,
  userDisplayName = null,
  subjectType = 'character',
}) {
  const findChar = (id) => roster.find(c => c?.id === id) || null;
  const primaryRecord = resolvedCharacterId
    ? (resolvedCharacterId === senderCharacterId ? character : findChar(resolvedCharacterId))
    : null;
  const primaryRefs = (resolvedCharacterId === senderCharacterId
    ? charRefs
    : [primaryRecord?.avatar_url, primaryRecord?.image_avatar_url]
  ).filter(Boolean).slice(0, 1);

  const subjects = [
    ...(resolvedCharacterId ? [{
      subject_type: 'character',
      subject_id: resolvedCharacterId,
      subject_name: primaryRecord?.name || null,
      role: 'primary',
      reference_image_count: primaryRefs.length,
      reference_images: primaryRefs,
      subject_fingerprint: `${resolvedCharacterId}:${primaryRefs.length}`,
    }] : []),
    ...additionalCharacterIds.map(id => {
      const c = findChar(id);
      const refs = [c?.avatar_url, c?.image_avatar_url].filter(Boolean).slice(0, 1);
      return {
        subject_type: 'character',
        subject_id: id,
        subject_name: c?.name || null,
        role: 'companion',
        reference_image_count: refs.length,
        reference_images: refs,
        subject_fingerprint: `${id}:${refs.length}`,
      };
    }),
    ...(userIsVisualSubject ? [{
      subject_type: 'user',
      subject_id: '__user__',
      subject_name: userDisplayName || null,
      role: 'user',
      reference_image_count: (userRefImages || []).length,
      reference_images: (userRefImages || []).slice(0, 4),
      subject_fingerprint: `__user__:${(userRefImages || []).length}`,
    }] : []),
  ];

  return {
    subject_type: subjectType,
    additional_character_ids: additionalCharacterIds,
    userIsVisualSubject,
    user_reference_images: userIsVisualSubject ? (userRefImages || []) : [],
    subjects,
    subject_count: subjects.length,
    // Declared legacy field — keeps the cast readable by the older reader too.
    selectedPeople: subjects.map(s => ({
      role: s.role,
      id: s.subject_id,
      displayName: s.subject_name,
    })),
  };
}