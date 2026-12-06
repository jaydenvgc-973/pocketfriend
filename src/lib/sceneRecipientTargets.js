/**
 * sceneRecipientTargets.js — the people a one-person scene interaction may be aimed at.
 *
 * A shakedown, a search, a warning or an escort involves ONE person who is actually here.
 * The facility's temporary Inmate counts — they are a person of this place, so a confined
 * character always has someone for the interaction. The user, placeholders, deceased
 * characters and infants are never offered.
 */

import { isInfantCharacter } from './characterAgeStage.js';

export function sceneRecipientTargets({ sceneParticipants = [], currentUserId = null } = {}) {
  const seen = new Set();
  return (sceneParticipants || [])
    .filter((p) => {
      if (!p || !p.id || p.isUser) return false;
      if (p.id === currentUserId) return false;
      if (String(p.id).startsWith("npc_owner_")) return false;
      if (p.life_status === "deceased" || p.status === "deceased") return false;
      if (isInfantCharacter(p)) return false;
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    })
    .map((p) => ({ id: p.id, name: p.name || p.display_name, avatar_url: p.avatar_url }));
}