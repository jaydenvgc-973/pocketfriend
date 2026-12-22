/**
 * visitDuration.ts
 *
 * The ordinary length of a visit.
 *
 * When a character arrives somewhere and has not established a different duration, the
 * established ordinary visit is three hours. It is measured from the arrival that actually
 * happened — `last_arrived_time`, written by the presence authority when they arrived at THIS
 * establishment — so opening the app, exiting Scenes, chatting, doing another activity in the
 * same place or being re-committed to the place they are already standing in never restarts it.
 *
 * ── WHAT IT IS, AND WHAT IT IS NOT ───────────────────────────────────────────
 * It holds back only OPTIONAL movement: the ordinary wandering that would otherwise carry
 * someone away from a place they have just settled into. It is never a confinement.
 *   • a developing need this place cannot answer still moves them
 *   • an urgent need, a work or school shift, a sleep obligation, a closure, an established
 *     commitment or the user's own direction all still move them
 *   • an explicitly established activity block or an authorized overnight stay is handled by
 *     its own lock, which takes precedence because it is evaluated first
 * It is a visit length, not a transportation duration, not the automation's interval, not an
 * arrival window, not the optional-outing guard, not a nap limit and not a nightlife cap.
 */

export const DEFAULT_VISIT_DURATION_MS = 3 * 60 * 60 * 1000;

/**
 * How much of the ordinary visit remains, from the arrival that actually happened.
 * No arrival record means no ordinary visit is in force — nothing is held back.
 */
export function defaultVisitRemainingMs(char, nowMs = Date.now()) {
  const arrivedMs = char?.last_arrived_time ? new Date(char.last_arrived_time).getTime() : NaN;
  if (!Number.isFinite(arrivedMs)) return 0;
  const elapsed = nowMs - arrivedMs;
  if (elapsed < 0) return DEFAULT_VISIT_DURATION_MS;
  return Math.max(0, DEFAULT_VISIT_DURATION_MS - elapsed);
}

/** True while the person is still inside the ordinary three-hour visit at this place. */
export function withinDefaultVisit(char, nowMs = Date.now()) {
  return defaultVisitRemainingMs(char, nowMs) > 0;
}

/**
 * Whether the person is at their own home rather than on a visit.
 *
 * Being at home is not a visit, so the ordinary visit length never applies there: returning
 * home after work or between errands leaves them free to go out again. This is decided from
 * the character's own residence, never from the parent World or property — someone can visit
 * a business inside the World they live in without being "home".
 */
export function atOwnHome(char, place = null) {
  const currentId = char?.resolved_current_location_id;
  if (!currentId) return false;

  const homeIds = [
    char?.current_home_location_id,
    char?.temporary_housing_location_id,
    char?.home_location_id,
    char?.vacation_mode === true ? char?.vacation_home_location_id : null,
  ].filter(Boolean);
  if (!homeIds.includes(currentId)) return false;

  // The place itself — no internal space claimed.
  const spaceId = char?.presence_space_id || null;
  if (!spaceId) return true;

  // The authorized residence inside a Vacation Home.
  if (char?.vacation_mode === true && char?.vacation_home_unit_id === spaceId) return true;

  // Their own residence inside a multi-dwelling property: the unit lists them as an occupant.
  const units = Array.isArray(place?.residential_units) ? place.residential_units : [];
  const unit = units.find((u) => u?.unit_id === spaceId);
  if (unit) return (unit.occupant_character_ids || []).includes(char?.id);

  // A business or communal space inside the same property is not their home.
  return false;
}