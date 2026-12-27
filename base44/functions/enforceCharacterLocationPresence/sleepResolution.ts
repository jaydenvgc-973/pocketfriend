/**
 * sleepResolution — where a character actually sleeps.
 *
 * Extracted verbatim from the presence authority so the file stays maintainable. These are
 * pure functions over the character and the location map: no network, no state, and the same
 * Vacation Home, temporary-housing, home and Unhoused Living Space rules as before.
 */

// A location is sleep-eligible if:
//   1. Its category is inherently sleep-permitting (home, hotel, shelter, generic,
//      confinement facilities, transportation), OR
//   2. It contains a sleep-permitting environment (residential or community).
// Multi-use locations (schools with dorms, community centers with residential
// space, mixed-use buildings) are eligible when they have at least one
// sleep-permitting environment — the primary category does not disqualify them.
const VALID_SLEEP_CATEGORIES = new Set([
  'home', 'hotel', 'shelter', 'generic',
  'jail', 'prison', 'detention_center', 'correctional_facility',
  'juvenile_detention', 'halfway_house', 'holding_cell',
  'transportation'
]);

const SLEEP_PERMITTING_ENVIRONMENT_TYPES = new Set(['residential', 'community']);

// An Unhoused Living Space — a tent, a bridge, a bench, a vacant lot — is a place a
// character really sleeps. It is not housing, and being able to sleep there never
// changes the character's housing status.
export function isUnhousedLivingSpace(loc) {
  const t = loc?.subtype;
  const list = Array.isArray(t) ? t : [t];
  return list.filter(Boolean).some(v => String(v).toLowerCase() === 'unhoused_living_space');
}

export function isValidSleepLocation(location) {
  if (!location) return false;
  // 1. Category-based eligibility — inherently sleep-permitting categories
  if (VALID_SLEEP_CATEGORIES.has(location.category || '')) return true;
  // 1b. An established place to stay without housing is sleep-eligible whatever its
  // category. The absence of a bed or a residence is not a disqualification.
  if (isUnhousedLivingSpace(location)) return true;
  // 2. Environment-based eligibility — multi-use locations with a sleep-permitting environment
  if (Array.isArray(location.environments)) {
    for (const env of location.environments) {
      if (SLEEP_PERMITTING_ENVIRONMENT_TYPES.has(env.type)) return true;
    }
  }
  // 3. A property that provides residences provides somewhere to sleep — a university dorm, a
  // residence inside a World, a building with units. The property's own classification (school,
  // business, community) never invalidates the residences inside it. Patient rooms and cells are
  // care and custody placements, not residences, and keep their own handling.
  const cat = String(location.category || '').toLowerCase();
  const careOrCustody = cat === 'medical' || cat === 'jail_prison' || location.is_confinement_facility === true;
  if (!careOrCustody) {
    if (Array.isArray(location.residential_units) && location.residential_units.length > 0) return true;
    if (Array.isArray(location.environments) && location.environments.some((e) => e?.type === 'residential')) return true;
  }
  return false;
}

export function resolveValidSleepLocationId(character, locationMap) {
  // ── VACATION HOME AUTHORITY ──────────────────────────────────────────────
  // When Vacation Mode is ON and a Vacation Home is designated, the Vacation
  // Home is the authoritative sleep/return-home target. The permanent home is
  // never overwritten — this is a temporary authority that ends when Vacation
  // Mode is turned OFF. The Vacation Home must satisfy existing sleep
  // eligibility (isValidSleepLocation) — it is NOT automatically valid just
  // because it was selected.
  if (character.vacation_mode === true && character.vacation_home_location_id) {
    const vacHome = locationMap[character.vacation_home_location_id];
    if (vacHome && isValidSleepLocation(vacHome)) {
      return character.vacation_home_location_id;
    }
  }
  // ── VACATION MODE: THE PERMANENT RESIDENCE IS NEVER THE SLEEP TARGET ─────
  // While Vacation Mode is ON, a sleep, nap or rest resolves inside the vacation the user
  // authorized: the designated Vacation Home when it is available, otherwise a place the
  // user selected for THIS vacation, otherwise the place the character already is. It never
  // falls back to the permanent residence — a character staying in a shared World is not
  // relocated home just to sleep, because they can already rest where they are.
  if (character.vacation_mode === true) {
    const vacIds = Array.isArray(character.vacation_location_ids) ? character.vacation_location_ids : [];
    const currentId = character.resolved_current_location_id;
    if (currentId && locationMap[currentId] &&
        (vacIds.length === 0 || vacIds.includes(currentId)) &&
        isValidSleepLocation(locationMap[currentId])) {
      return currentId;
    }
    const authorized = vacIds.find((locId) => locationMap[locId] && isValidSleepLocation(locationMap[locId]));
    if (authorized) return authorized;
    const permanentHomeIds = [character.current_home_location_id, character.home_location_id].filter(Boolean);
    if (currentId && !permanentHomeIds.includes(currentId)) return currentId;
    // The designation is the user's authority. A Vacation Home this lookup does not
    // contain is a lookup gap — the permanent residence is still never the target, so
    // this must not fall through to the home chain below.
    return character.vacation_home_location_id || null;
  }
  if (character.temporary_housing_location_id && locationMap[character.temporary_housing_location_id]) {
    return character.temporary_housing_location_id;
  }
  if (character.current_home_location_id && locationMap[character.current_home_location_id]) {
    return character.current_home_location_id;
  }
  if (character.home_location_id && locationMap[character.home_location_id]) {
    return character.home_location_id;
  }
  return null;
}