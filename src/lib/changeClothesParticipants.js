/**
 * Who may be chosen in Change Clothes.
 *
 * The people taking part in THIS scene — the selected cast the scene is actually running
 * with (the same list the scene's own cast chips show), or the watched cast while
 * observing — and nobody else. A resident or employee of the parent place who was not
 * selected is not a scene participant.
 *
 * Full character records are returned so each target's own closet is available; the
 * selected cast may be carried as presence projections, so each one is resolved back to
 * its character record. No record is copied or altered.
 */
export function resolveChangeClothesParticipants({ observeMode, observeCast, selectedCast, characters }) {
  const source = observeMode ? (observeCast || []) : (selectedCast || []);
  const seen = new Set();
  const list = [];
  for (const person of source) {
    if (!person?.id || seen.has(person.id)) continue;
    // The character record holds the closet; a presence projection does not.
    const full = (characters || []).find((c) => c.id === person.id) || person;
    seen.add(full.id);
    list.push(full);
  }
  return list;
}