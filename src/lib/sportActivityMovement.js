/**
 * sportActivityMovement.js — activity-based movement for the Scenes sporting activities.
 *
 * A sporting activity is performed where it is actually possible. When the space the scene
 * occupies does not provide it, the participants are moved to an approved recreational space
 * the property already holds, using the app's existing movement: the scene's own space
 * change, and the authoritative presence writer (updateCharacterLocation).
 *
 * Nothing is created, no travel rule is added, and only the people taking part move.
 */

/** Move the participating characters (and the scene) into one approved space. */
export async function moveParticipantsToSpace(space, { base44, location, participants = [], setActiveZone, changeSpace }) {
  if (!space || !location?.id) return;
  const spaceId = String(space.spaceId || "");
  // A shared facility is a room of the property; a residence, business or communal space is
  // a space of its own. Both are reached through the existing space change.
  if (spaceId.startsWith("zone:")) {
    if (space.zoneName) setActiveZone?.(space.zoneName);
  } else {
    changeSpace?.(spaceId);
    if (space.zoneName) setActiveZone?.(space.zoneName);
  }
  // Only the people participating move. Their authoritative presence records the exact
  // space they entered, so every surface agrees on where they are.
  const people = (participants || []).filter((p) => p?.id && !p.isUser && !p.isNpc);
  await Promise.all(people.map((p) => base44.functions.invoke("updateCharacterLocation", {
    characterId: p.id,
    locationId: location.id,
    presenceStatus: "visiting",
    locationType: "visit",
    sourceReason: "sport_activity",
    spaceId: space.spaceId,
  }).catch(() => {})));
}

/**
 * Gate before a sporting activity runs.
 *   'continue' — it happens where the characters already are (or it is not a sport at all)
 *   'pick'     — more than one approved space exists; the user chooses
 *   'blocked'  — no approved space exists, so it cannot be performed
 */
export async function prepareSportActivity(action, { base44, location, participants = [], setActiveZone, changeSpace, setPicker, setMessages }) {
  if (!action?.sport_activity) return "continue";
  if (action.sport_here !== false) return "continue";
  const spaces = Array.isArray(action.sport_spaces) ? action.sport_spaces : [];
  if (spaces.length === 0) {
    setMessages?.((prev) => [...prev, {
      id: `${Date.now()}_sport_none`,
      sender: "narrative",
      content: `There is nowhere here to ${String(action.label || "do that").toLowerCase()}.`,
      timestamp: new Date().toISOString(),
    }]);
    return "blocked";
  }
  if (spaces.length > 1) {
    setPicker?.({ action, spaces });
    return "pick";
  }
  await moveParticipantsToSpace(spaces[0], { base44, location, participants, setActiveZone, changeSpace });
  return "continue";
}