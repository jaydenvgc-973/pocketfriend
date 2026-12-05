/**
 * sceneDirectedPartners.js — who a directed scene activity may be aimed at.
 *
 * Kept out of the Scene page so the eligibility rule has one home. It answers the same
 * question the strip already asked — everyone here except the person acting, and only
 * established adults for an adults-only activity — and adds nothing except the two
 * established restrictions: a romantic or intimate activity is not offered between two
 * people whose own family relationship prohibits it, and Moonwink is not offered while
 * either person is asleep.
 */

import { pairingBarrier, isRomanticActivity } from './romanticEligibility.js';

/**
 * @param {object} args
 * @param {object} args.action              the directed action being offered
 * @param {string|null} args.actorId        the person acting, when one was chosen
 * @param {Array}  args.candidates          the people already offered by the existing rule
 * @param {Array}  [args.characters]        account characters, for full records
 * @param {Array}  [args.sceneParticipants] people in the scene
 * @param {Array}  [args.observeCast]       the cast of a watched scene
 * @param {boolean} args.observeMode        watching without taking part
 * @param {object} [args.userParticipant]   the user, when they are present
 * @param {object} [args.locationMap]
 */
export function sceneDirectedPartners({
  action,
  actorId = null,
  candidates = [],
  characters = [],
  sceneParticipants = [],
  observeCast = [],
  observeMode = false,
  userParticipant = null,
  locationMap = null,
}) {
  const eligible = (candidates || []).filter((t) => t.id !== actorId);
  if (!isRomanticActivity(action)) return eligible;

  const recordFor = (id) => {
    if (!id) return null;
    return (characters || []).find((c) => c.id === id)
      || (sceneParticipants || []).find((p) => p.id === id)
      || (observeCast || []).find((c) => c.id === id)
      || null;
  };

  const actor = actorId ? recordFor(actorId) : (observeMode ? null : userParticipant);
  return eligible.filter((target) => {
    const targetRecord = recordFor(target.id) || target;
    return !pairingBarrier({ action, personA: actor, personB: targetRecord, locationMap });
  });
}