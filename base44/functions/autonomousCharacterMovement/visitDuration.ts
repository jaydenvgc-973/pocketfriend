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