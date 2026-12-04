/**
 * instantImagePresenceAuthority
 *
 * Instant Image is the character's CURRENT moment. Current resolved presence is the only
 * authority for WHERE that moment is. A narrative can add context to that moment — what they
 * are doing, which room, who is with them — but it can never move it, and it can never
 * contradict it.
 *
 * Anything that asserts a different place, or a state the character is not in, describes a
 * moment that has already passed: it is excluded from the request entirely (not ranked lower,
 * not weighted down). The decision is made from the PLACE and STATE the text asserts — never
 * from how much time has passed, and never by generating a new narrative first.
 *
 * The place names it compares against are the user's own configured places (every location,
 * residence and business in the world), so "asleep at 393 Madison Ave" is recognised as a
 * different place than the property the character is standing in right now.
 */

const norm = (value) => (typeof value === 'string' ? value.trim().toLowerCase() : '');

function mentions(text, term) {
  if (!text || !term) return false;
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(text);
}

// Presence states that mean the character is definitively somewhere other than home.
const AWAY_FROM_HOME = [
  'at_work', 'at_school', 'visiting', 'traveling', 'under_supervision',
  'temporary_housing', 'incarcerated', 'house_arrest', 'confined', 'hospitalized',
  'rabbit_hole',
];

// States in which being asleep or lying down is impossible: the character is out in the world.
const AWAKE_AWAY = [
  'at_work', 'at_school', 'visiting', 'traveling', 'under_supervision',
  'incarcerated', 'house_arrest', 'confined', 'temporary_housing', 'rabbit_hole',
];

// A narrative that puts the character in bed while they are out of the house describes the
// night before, not this moment.
const SLEEP_ASSERTIONS = [
  'asleep', 'sleeping', 'in bed', 'in his bed', 'in her bed', 'in their bed', 'in our bed',
  'bed together', 'under the covers', 'mattress', 'duvet', 'napping', 'fell asleep',
];

const HOME_ASSERTIONS = [
  'at home', 'back home', 'in their apartment', 'in his apartment', 'in her apartment',
  'in our apartment', 'in the apartment',
];

// A place whose name is a plain common word says nothing about which place is meant.
const GENERIC_PLACE_WORDS = new Set([
  'home', 'house', 'apartment', 'office', 'work', 'school', 'store', 'shop', 'park',
  'hospital', 'jail', 'prison', 'shelter', 'hotel', 'clinic', 'restaurant', 'bar', 'cafe',
  'church', 'mall', 'gym', 'street', 'city', 'town', 'building', 'complex', 'downtown',
]);

/** Every place in the world that is NOT where the character is right now. */
function otherPlaceNames(locationMap, currentLocationId) {
  const names = new Set();
  const add = (value) => {
    const n = norm(value);
    if (!n || n.length < 4) return;
    if (GENERIC_PLACE_WORDS.has(n)) return;
    names.add(n);
  };
  for (const loc of Object.values(locationMap || {})) {
    if (!loc || loc.id === currentLocationId) continue;
    add(loc.name);
    for (const unit of loc.residential_units || []) add(unit?.unit_name);
    for (const env of loc.environments || []) add(env?.name);
    for (const wp of loc.workplaces || []) add(wp?.name);
  }
  return [...names];
}

export function buildInstantImagePresenceAuthority({ character, presenceStatus = null, locationMap = null }) {
  const locationId = character?.resolved_current_location_id || null;
  const locationName = character?.resolved_current_location_name || null;
  const status = presenceStatus || character?.resolved_presence_status || null;

  const conflictTerms = [];

  // ── ANOTHER PLACE, NAMED ─────────────────────────────────────────────────────
  // "The first light of Friday morning filters through the blinds at 393 Madison Ave" is a
  // different place than the property the character is in now, so that narrative is the
  // night before. The comparison uses the user's real places, not a fixed word list.
  conflictTerms.push(...otherPlaceNames(locationMap, locationId));

  // ── THE WORKPLACE AND THE SCHOOL ─────────────────────────────────────────────
  // Listed by name even when the record carries no id for them: a legacy or service record
  // can name its employer without linking the location, and a line naming the yard, the
  // office or the campus moves the scene just the same.
  const workId = character?.occupation_location_id || character?.current_work_location_id || null;
  const workName = norm(character?.occupation_location_name);
  if (status !== 'at_work') {
    if (workName && workName !== norm(locationName)) conflictTerms.push(workName);
    if (workId && workId !== locationId) conflictTerms.push(workName);
    conflictTerms.push('at work', 'at the office', 'at the workplace', 'at their desk', 'on the clock');
  }

  const schoolId = character?.education_location_id || character?.current_school_location_id || null;
  const schoolName = norm(character?.education_location_name);
  if (status !== 'at_school') {
    if (schoolName && schoolName !== norm(locationName)) conflictTerms.push(schoolName);
    if (schoolId && schoolId !== locationId) conflictTerms.push(schoolName);
    conflictTerms.push('at school', 'in class', 'in the classroom', 'on campus', 'in a lecture');
  }

  // ── HOME, WHILE OUT OF IT ────────────────────────────────────────────────────
  if (AWAY_FROM_HOME.includes(status)) {
    conflictTerms.push(...HOME_ASSERTIONS);
  }

  const terms = conflictTerms.filter(term => term && term.length >= 3);

  // ── A STATE THE CHARACTER IS NOT IN ──────────────────────────────────────────
  // Being out at work or out in the world and lying in bed are mutually exclusive. A narrative
  // that has them in bed while they are at work describes a moment that has passed.
  const sleepConflicts = AWAKE_AWAY.includes(status);

  /** True when this text places the character somewhere — or in some state — other than their presence. */
  function assertsConflictingPlace(text) {
    const lowered = norm(text);
    if (!lowered) return false;
    if (terms.some(term => mentions(lowered, term))) return true;
    if (sleepConflicts && SLEEP_ASSERTIONS.some(phrase => lowered.includes(phrase))) return true;
    return false;
  }

  return {
    locationId,
    locationName,
    presenceStatus: status,
    conflictTerms: terms,
    assertsConflictingPlace,
    /**
     * The narratives that belong to the current moment, newest first. A narrative that asserts
     * a place or a state the character is not in is dropped. An empty result is a valid answer:
     * the moment is built from presence, current activity and current state.
     */
    applicableNarratives(list) {
      const kept = [];
      let excludedCount = 0;
      for (const text of list || []) {
        if (!norm(text)) continue;
        if (assertsConflictingPlace(text)) {
          excludedCount += 1;
          continue;
        }
        kept.push(text);
      }
      return Object.assign(kept, { excludedCount });
    },
  };
}