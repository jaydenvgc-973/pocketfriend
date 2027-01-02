import { STORY_EVENT_CROSS_ACCOUNT_ADMINS } from "@/lib/adminCrossAccountStoryCharacters";

/**
 * interviewStoryEvent
 *
 * "Participate in Interview" at an Entertainment Studio, Radio Broadcasting, Television
 * Broadcasting or Printed Media venue opens the app's EXISTING Story Event creation tool
 * inside the current scene. There is no interview system here: the same Story Event
 * interface, the same createStoryEvent call and the same processing pipeline are used.
 *
 * This file only recognises the activity and works out which of the scene's own people the
 * existing selector may take part with. Ownership is never changed, nothing is copied and
 * every person is preselected by their own character ID.
 */

// The four venue types' own Participate in Interview activities. They are identified by the
// activity itself, so any location of these venue types works — not only named venues.
export const INTERVIEW_PARTICIPATION_ACTION_IDS = [
  "studio_participate_interview",
  "radio_participate_interview",
  "tv_participate_interview",
  "press_participate_interview",
];

export function isInterviewParticipation(action) {
  if (!action) return false;
  return action.interview_participation === true || INTERVIEW_PARTICIPATION_ACTION_IDS.includes(action.id);
}

export function isInterviewAdmin(user) {
  const email = (user?.email || "").toLowerCase();
  return !!email && STORY_EVENT_CROSS_ACCOUNT_ADMINS.includes(email);
}

/**
 * The people in this scene who are NOT already in the account's own Story Event selection
 * list — the account's own characters plus the other administrator account's characters.
 *
 * An administrator takes part with EVERY character actually in the scene, whatever account
 * owns them, so those people are read individually by their own character ID. Only the people
 * who are in this scene are ever requested: an owner's other characters are never retrieved.
 *
 * A regular account gets nothing here: its selection is its own characters, unchanged.
 */
export function resolveAdditionalSceneCharacterIds({
  people = [],
  characters = [],
  crossAccountCharacters = [],
  currentUser = null,
}) {
  if (!isInterviewAdmin(currentUser)) return [];

  const alreadyListed = new Set(
    [...(characters || []), ...(crossAccountCharacters || [])]
      .filter((c) => c?.id)
      .map((c) => c.id)
  );

  const seen = new Set();
  return (people || [])
    .filter((p) => p?.id && !alreadyListed.has(p.id))
    .filter((p) => {
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    })
    .map((p) => p.id);
}

/**
 * The scene's people who are preselected in the existing Story Event creator:
 *   - a regular account: its own characters in the scene (the existing restriction stands);
 *   - the two designated administrator accounts: every character in the scene — their own,
 *     the other administrator account's, and any other account's character who is actually
 *     here, which is added to the list and preselected rather than merely made selectable.
 */
export function resolveInterviewParticipantIds({
  people = [],
  characters = [],
  crossAccountCharacters = [],
  sceneCharacters = [],
  currentUser = null,
}) {
  const isAdmin = isInterviewAdmin(currentUser);

  const ownIds = new Set((characters || []).filter((c) => c?.id).map((c) => c.id));
  const selectableIds = isAdmin
    ? new Set(
        [...(characters || []), ...(crossAccountCharacters || []), ...(sceneCharacters || [])]
          .filter((c) => c?.id)
          .map((c) => c.id)
      )
    : ownIds;

  const seen = new Set();
  return (people || [])
    .filter((p) => p?.id && selectableIds.has(p.id))
    .filter((p) => {
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    })
    .map((p) => p.id);
}