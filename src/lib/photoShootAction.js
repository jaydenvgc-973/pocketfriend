/**
 * photoShootAction.js
 *
 * "Set Up Photo Shoot" is not a performance of its own: it opens the Scenes page's existing
 * Photo option — the same Scene Photo loadout and the same image generation — with the
 * people taking part, the room on screen and the shoot's own context carried in.
 *
 * Nothing here generates anything. It only recognises the activity and prepares the seed
 * the existing modal already accepts (initialParticipantIds / initialPrompt).
 */

/** Is this the activity that opens the existing Photo loadout rather than being performed? */
export function isPhotoShootAction(action) {
  return action?.photo_shoot === true;
}

/**
 * The people, the room and the shoot's context for the existing Photo loadout.
 * A shoot is the studio's own work: it is photographed where the shoot is set up, with the
 * people taking part in it.
 */
export function buildPhotoShootSeed({ people = [], locationName = null, zoneName = null }) {
  const cast = (people || []).filter((p) => p?.id);
  const names = cast.map((p) => p.name || p.display_name).filter(Boolean);
  const where = [locationName, zoneName].filter(Boolean).join(" — ");
  const who = names.length > 0 ? names.join(" and ") : "the people in the shoot";

  return {
    participantIds: cast.map((p) => p.id),
    prompt: `A photo shoot at ${where || "this place"}. ${who} posed for the shoot while the photographs are actually taken — the studio's own lighting, backdrop and camera setup, the shoot in progress rather than a picture of an empty set. Photorealistic.`,
  };
}