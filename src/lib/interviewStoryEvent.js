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

/**
 * The scene's people, limited to the characters the existing Story Event participant selector
 * can actually offer this account:
 *   - a regular account: its own characters only (the existing restriction is unchanged);
 *   - the two designated administrator accounts: their own characters and the other
 *     administrator account's characters, which is what the selector already lists.
 * Anyone in the scene outside that set is simply not preselected.
 */
export function resolveInterviewParticipantIds({
  people = [],
  characters = [],
  crossAccountCharacters = [],
  currentUser = null,
}) {
  const email = (currentUser?.email || "").toLowerCase();
  const isCrossAccountAdmin = STORY_EVENT_CROSS_ACCOUNT_ADMINS.includes(email);

  const ownIds = new Set((characters || []).filter((c) => c?.id).map((c) => c.id));
  const selectableIds = isCrossAccountAdmin
    ? new Set([...(characters || []), ...(crossAccountCharacters || [])].filter((c) => c?.id).map((c) => c.id))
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