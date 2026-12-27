/**
 * healthArrivalBenefit — the benefit of a trip actually made for a Health need.
 *
 * When a character autonomously travels somewhere specifically to look after their Health,
 * arriving is the activity. The established benefit of that activity is applied to the
 * persisted Health value at the arrival itself, through the same needs fields the rest of
 * the app reads — no visit to Scenes, no further activity selection and no wait for the
 * next hourly calculation is required.
 *
 * The amounts are the established activity amounts the app already pays for these actions:
 *   medical facility  → attending a medical appointment  → Health +18
 *   gym               → working out at the gym           → Health +14
 *
 * What this deliberately does NOT do:
 *   - It does not fire for a trip whose purpose was something else. Standing in a gym for
 *     an unrelated reason, working a shift at a hospital, or visiting a patient there is
 *     presence, not care, and earns nothing here.
 *   - It does not fire while the character is in a rest, recovery or hospital state. Those
 *     keep their own established recovery.
 *   - It does not pay the same activity twice. The activity it credits is written to
 *     current_activity, which is the app's established record of what the character is
 *     actually doing; an arrival that is already that activity at that place is skipped.
 *   - It does not change any other Life Need, and it never touches the hourly context
 *     rates that continue to apply for as long as they are at the place.
 */

// The established activity and its established benefit, by the kind of place that provides it.
export const HEALTH_ARRIVAL_ACTIVITIES = {
  medical: { activity: 'attending a medical appointment', gain: 18 },
  gym: { activity: 'working out at the gym', gain: 14 },
};

const REST_STATES = ['sleeping', 'napping', 'passed_out', 'hospitalized'];

// A character who works at the destination is there to work, not to be treated.
function worksAt(character, locationId) {
  if (!locationId) return false;
  if (character.occupation_location_id === locationId) return true;
  const additional = Array.isArray(character.additional_occupation_locations)
    ? character.additional_occupation_locations
    : [];
  return additional.some((entry) => entry?.location_id === locationId);
}

/**
 * Applies the arrival benefit when — and only when — this trip was made for Health.
 * Returns what was applied, or null when nothing was owed.
 */
export async function applyHealthArrivalBenefit(base44, character, destination, topNeed, { worksAtDestination = null } = {}) {
  if (!character || !destination) return null;
  if ((topNeed?.key || '') !== 'health') return null;

  const purpose = HEALTH_ARRIVAL_ACTIVITIES[(destination.category || '').toLowerCase()];
  if (!purpose) return null;

  if (REST_STATES.includes(character.resolved_presence_status || '')) return null;
  if (character.resolved_presence_status === 'at_work' || character.resolved_presence_status === 'at_school') return null;
  // An establishment inside a place is judged by itself. Its parent property shares an id with
  // the person's own home and workplace, so the id cannot answer this question for it — the
  // caller that knows the establishment says whether this is where the person works.
  const worksHere = worksAtDestination === null ? worksAt(character, destination.id) : worksAtDestination === true;
  if (worksHere) return null;

  // Already credited: this is the same activity at the same place, so the visit has been
  // paid for. A genuinely new arrival carries a different activity, or a different place.
  const alreadyCredited = (character.current_activity || '').trim() === purpose.activity
    && character.resolved_current_location_id === destination.id;
  if (alreadyCredited) return null;

  const before = character.health_value ?? 80;
  const after = Math.min(100, Math.max(0, before + purpose.gain));
  if (after === before) return null;

  await base44.asServiceRole.entities.Character.update(character.id, {
    health_value: after,
    current_activity: purpose.activity,
  });

  console.log(
    `[healthArrivalBenefit] ${character.name}: arrived at ${destination.name} for health — `
    + `${purpose.activity}, health ${Math.round(before)} → ${Math.round(after)}`
  );

  return {
    activity: purpose.activity,
    location_id: destination.id,
    location_name: destination.name,
    gain: after - before,
    health_before: Math.round(before),
    health_after: Math.round(after),
  };
}