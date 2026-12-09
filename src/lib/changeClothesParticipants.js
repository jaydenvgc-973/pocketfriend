/**
 * Who may be chosen in Change Clothes.
 *
 * The people taking part in THIS scene — the selected cast (and the watched cast while
 * observing) — and nobody else. A resident or employee of the parent place who was not
 * selected is not a scene participant, and another account's character is only here if
 * they were legitimately selected and shared.
 *
 * Full character records are returned so each target's own closet is available; no
 * record is copied or altered.
 */
export function resolveChangeClothesParticipants({ observeMode, observeCast, characters, broughtCharacters }) {
  const source = observeMode ? (observeCast || []) : (broughtCharacters || []);
  const seen = new Set();
  const list = [];
  for (const person of source) {
    if (!person?.id || seen.has(person.id)) continue;
    // Observe candidates may be lightweight presence objects; the character record holds
    // the closet. A watched cast member is still only that selected person.
    const full = (characters || []).find((c) => c.id === person.id) || person;
    seen.add(full.id);
    list.push(full);
  }
  return list;
}