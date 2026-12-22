/**
 * sceneParticipantLists — the people a watched scene can offer.
 *
 * Lifted out of the Scenes page unchanged so that page keeps room for the behaviour that
 * belongs to it. It makes no decision of its own: who is eligible is exactly what it was.
 */

/**
 * Everyone the observer may choose from in a watched scene: the characters who were
 * brought, the people already at this place, and any court participant taking part by
 * remote link. Background people appear only when they were deliberately chosen.
 */
export function buildObserveCandidates({
  observeMode,
  selectedNpcIds = [],
  broughtCharacters = [],
  sceneParticipants = [],
  remoteParticipants = [],
  currentUserId = null,
  isUserPresenceEntity,
}) {
  if (!observeMode) return [];
  const chosenBackground = new Set(selectedNpcIds || []);
  const seen = new Set();
  const list = [];
  const push = (p) => {
    if (!p?.id || seen.has(p.id)) return;
    if (isUserPresenceEntity(p, currentUserId) || p.id === currentUserId) return;
    const background = p.isNpc === true || String(p.id).startsWith("npc_");
    if (background && !chosenBackground.has(p.id)) return;
    if (background && !p.name) return;
    seen.add(p.id);
    list.push(background ? { ...p, isNpc: true } : p);
  };
  [...broughtCharacters, ...sceneParticipants].forEach(push);
  // A court participant taking part by remote link is in the proceeding without being
  // in the room: they can speak and be spoken to, and never appear in a picture of it.
  remoteParticipants.forEach((p) => push({ ...p, isNpc: false, isRemoteParticipant: true }));
  return list;
}

/** The characters who were sent into this scene — the ones actually brought. */
export function buildObserveSentIds(broughtCharacters = []) {
  return broughtCharacters.filter((c) => !c.isNpc && c.id).map((c) => c.id);
}

/**
 * The people carried into the next scene or ride: real characters only, each once, never
 * a background person and never the account holder.
 */
export function buildNextSceneParticipants({ observeMode, observeCast = [], traveledWithChars = [], selectedNpcs = [], extraNpcs = [], currentUserId = null }) {
  return (observeMode ? observeCast : [...traveledWithChars, ...selectedNpcs, ...extraNpcs])
    .filter((c, i, arr) => c?.id && arr.findIndex((x) => x.id === c.id) === i && !c.isNpc && !String(c.id).startsWith("npc_") && c.id !== currentUserId)
    .map((c) => ({ id: c.id, name: c.name || c.display_name, avatar_url: c.avatar_url }));
}

/**
 * The people who are in the moment by default. The characters who were sent, or — when
 * nobody was sent — the people already at this place. The household's assigned caregiver
 * and the children they supervise are part of a watched residence, so those children are
 * never left in the moment alone.
 */
export function buildObserveDefaultIds({
  observeSentIds = [],
  presentHereIds = [],
  observeCandidates = [],
  isAssignedCaregiverHere,
  supervisedChildIds = [],
  isResidentialSpace = false,
}) {
  const base = observeSentIds.length > 0 ? observeSentIds : presentHereIds;
  // A living space is watched with the people who actually live in it. The surrounding
  // property's staff and general population are never placed inside someone's room, suite
  // or apartment by default — they stay offered, and the user may still add them.
  const chosenBackground = observeCandidates
    .filter((c) => c.isNpc && (!isResidentialSpace || c.npcType === 'resident'))
    .map((c) => c.id);
  const supervision = observeCandidates
    .filter((c) => {
      if (c.isNpc === true) return false;
      if (isAssignedCaregiverHere(c)) return true;
      return supervisedChildIds.includes(c.id);
    })
    .map((c) => c.id);
  return [...new Set([...base, ...chosenBackground, ...supervision])];
}