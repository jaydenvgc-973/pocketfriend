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

// THE PLACE IS SLEEP-PERMITTING IN ITS OWN RIGHT — by its category, by being an established
// place to stay without housing, or by containing a communal space, which is shared by the
// people who use it. This is a statement about the place, never about the residences it
// happens to contain: a property holding apartments is not thereby one large bedroom, and
// this function must never say that it is.
export function isValidSleepLocation(location) {
  if (!location) return false;
  if (VALID_SLEEP_CATEGORIES.has(location.category || '')) return true;
  if (isUnhousedLivingSpace(location)) return true;
  if (Array.isArray(location.environments)) {
    for (const env of location.environments) {
      if (env?.type === 'community') return true;
    }
  }
  return false;
}

// THE LIVING SPACE THIS PERSON ACTUALLY OCCUPIES INSIDE A PLACE.
// A university's dormitory is somewhere its residents sleep; its classrooms, offices and
// lecture halls are not. A World's apartments are somewhere their occupants sleep; its
// streets are not. A hospital's patient rooms belong to the patients admitted to them, not to
// the staff working there. So what makes a property sleepable for one person is their own
// accommodation inside it — the residential unit or residential environment they are an
// occupant of, or the room a registered stay is held in. Nothing is assigned or created here.
export function occupiesLivingSpaceAt(location, character) {
  if (!location || !character?.id) return false;
  const units = Array.isArray(location.residential_units) ? location.residential_units : [];
  if (units.some((u) => (u?.occupant_character_ids || []).includes(character.id))) return true;
  const envs = Array.isArray(location.environments) ? location.environments : [];
  if (envs.some((e) => (e?.occupant_character_ids || []).includes(character.id))) return true;
  // A registered stay — a hotel room or an admitted patient room — is an accommodation.
  const context = location.resident_housing_context || {};
  const now = Date.now();
  for (const unit of units) {
    const raw = context[`hotel_stay:${unit.unit_id}`];
    if (!raw) continue;
    try {
      const stays = JSON.parse(raw);
      if (Array.isArray(stays) && stays.some((s) => s && s.id === character.id &&
          s.check_out_at && new Date(s.check_out_at).getTime() > now)) return true;
    } catch (_) { /* a malformed registry never hides a stay */ }
  }
  return false;
}

// MAY THIS PERSON SLEEP HERE?
// Three legitimate grounds, and nothing else: the place is sleepable in its own right; or it
// is the residence this character's own record establishes for them (their home, or their
// temporary housing); or they occupy their own living space inside it. Everything else inside
// a property — a classroom, an office, someone else's unit, a shop floor — stays unavailable.
export function isValidSleepLocationForCharacter(location, character) {
  if (!location) return false;
  if (!character) return isValidSleepLocation(location);

  // AN ADMITTED PATIENT SLEEPS IN THEIR OWN PATIENT ACCOMMODATION, NOT ANYWHERE IN THE
  // BUILDING. Admission establishes that they are a patient; the room their admission
  // assigned establishes where they are accommodated. A ward corridor, a treatment room,
  // an office or another patient's room is not theirs to sleep in, exactly as a classroom
  // is not a resident student's bedroom.
  if (inPatientAccommodation(location, character)) return true;

  // A PROPERTY THAT CONTAINS RESIDENCES IS A CONTAINER, NOT A BEDROOM.
  // Once a place holds its own residences — apartments, dorm rooms, patient rooms, tents —
  // the question is not what the building is, but which space inside it belongs to this
  // person. A university's dormitory is a place its residents sleep; its classrooms are not.
  // A World's apartments are places their occupants sleep; its streets are not. A patient's
  // room belongs to the patient, not to the staff working the ward.
  //
  // A MATCHING PARENT ID IS NOT OCCUPANCY. That this character's residence sits inside this
  // property says where they LIVE; it says nothing about which part of the property they are
  // standing in right now. Evaluating it first made a whole building sleepable for its
  // residents — the classroom, the ward, the shop floor — which is exactly the unrestricted
  // eligibility this must not grant. So inside such a property only the person's own living
  // space counts, and it is evaluated before any residence-id match.
  const units = Array.isArray(location.residential_units) ? location.residential_units : [];
  const envs = Array.isArray(location.environments) ? location.environments : [];
  const holdsResidences = units.length > 0 || envs.some((e) => e?.type === 'residential');
  if (holdsResidences) return isInOwnLivingSpace(location, character);

  // A place that holds no residences is sleep-permitting by its own established character:
  // this person's own recorded residence, its category, an Unhoused Living Space, or a
  // communal space shared by the people who use it.
  const ownResidenceIds = [
    character.current_home_location_id,
    character.home_location_id,
    character.temporary_housing_location_id,
  ].filter(Boolean);
  if (ownResidenceIds.includes(location.id)) return true;

  return isValidSleepLocation(location);
}

/**
 * THE LIVING SPACE THIS PERSON ACTUALLY OCCUPIES INSIDE A PLACE, named as the movement
 * records name it — a residential unit's own unit_id, or a residential environment's
 * 'communal:<id>'. A move has a destination; this is how the destination is resolved from
 * the property's own existing assignments. Nothing is created or reassigned.
 */
export function ownLivingSpaceOf(location, character) {
  if (!location || !character?.id) return null;
  const units = Array.isArray(location.residential_units) ? location.residential_units : [];
  const unit = units.find((u) => (u?.occupant_character_ids || []).includes(character.id));
  if (unit?.unit_id) return { space_id: unit.unit_id, space_name: unit.unit_name || null };
  const envs = Array.isArray(location.environments) ? location.environments : [];
  const env = envs.find((e) => (e?.occupant_character_ids || []).includes(character.id));
  if (env?.id) return { space_id: `communal:${env.id}`, space_name: env.name || null };
  // A registered stay — a hotel room or an admitted patient room — is an accommodation.
  const context = location.resident_housing_context || {};
  const now = Date.now();
  for (const u of units) {
    const raw = context[`hotel_stay:${u.unit_id}`];
    if (!raw) continue;
    try {
      const stays = JSON.parse(raw);
      if (Array.isArray(stays) && stays.some((s) => s && s.id === character.id &&
          s.check_out_at && new Date(s.check_out_at).getTime() > now)) {
        return { space_id: u.unit_id, space_name: u.unit_name || null };
      }
    } catch (_) { /* a malformed registry never hides a stay */ }
  }
  return null;
}

/**
 * IS THIS PATIENT IN THE PATIENT ACCOMMODATION THEIR ADMISSION ASSIGNED?
 *
 * A medical facility is not one large bed. Admission establishes that the person is a
 * patient; the room the facility assigned them establishes where they are accommodated, and
 * that room is read from the facility's own existing records (the patient-room occupancy or
 * a registered stay). When a movement has recorded which space they are actually in, that
 * space must be the room itself. Nothing is assigned, created or converted into a bedroom.
 */
export function inPatientAccommodation(location, character) {
  if (!location || !character?.id) return false;
  if (character.resolved_presence_status !== 'hospitalized') return false;
  if (character.resolved_current_location_id !== location.id) return false;
  if (String(location.category || '').toLowerCase() !== 'medical') return false;
  const residence = ownLivingSpaceOf(location, character);
  if (!residence) return false;
  const spaceBelongsToThisPlace = character.presence_space_location_id
    ? character.presence_space_location_id === location.id
    : true;
  const occupied = spaceBelongsToThisPlace ? (character.presence_space_id || null) : null;
  // No recorded space: the room the admission assigned IS where they are accommodated.
  if (!occupied) return true;
  return occupied === residence.space_id;
}

/**
 * IS THE PERSON STANDING IN THEIR OWN ACCOMMODATION RIGHT NOW?
 *
 * Living in a building does not make every room in it a bedroom. A classroom, a ward, a
 * shop floor and another resident's unit all sit inside a property somebody lives in, and
 * none of them is theirs to sleep in. Eligibility is therefore about the SPACE the person
 * actually occupies, not the property that contains it: their own unit, or a zone of it.
 * No space recorded means the property itself is their presence, which is their residence.
 */
export function isInOwnLivingSpace(location, character) {
  const residence = ownLivingSpaceOf(location, character);
  if (!residence) return false;
  // A PATIENT'S ACCOMMODATION IS THE ROOM THEIR ADMISSION ASSIGNED, never the facility as a
  // whole. Their presence is judged against that room exactly as a resident's is judged
  // against their unit, so a ward corridor is not a bedroom here either.
  if (inPatientAccommodation(location, character)) return true;
  // THE SPACE ACTUALLY OCCUPIED DECIDES, AND ONLY A SPACE OF THIS PLACE COUNTS. A space
  // left over from a previous location never claims presence in this one.
  const spaceBelongsToThisPlace = character?.presence_space_location_id
    ? character.presence_space_location_id === location.id
    : true;
  const occupied = spaceBelongsToThisPlace ? (character?.presence_space_id || null) : null;
  // HAVING A RESIDENCE IS NOT OCCUPYING IT. Someone who lives in a studio inside a
  // university is not thereby standing in that studio while attending a class or working at
  // a business in the same building. An unrecorded space therefore grants nothing here: the
  // existing internal-movement pathway resolves and commits their accommodation first, and
  // the existing autonomous caller resubmits the sleep request against it.
  if (!occupied) return false;
  return occupied === residence.space_id;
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
    if (vacHome && isValidSleepLocationForCharacter(vacHome, character)) {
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
        isValidSleepLocationForCharacter(locationMap[currentId], character)) {
      return currentId;
    }
    const authorized = vacIds.find((locId) => locationMap[locId] && isValidSleepLocationForCharacter(locationMap[locId], character));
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
  // ── A RESIDENCE ESTABLISHED BY THE PROPERTY ITSELF ──────────────────────────
  // A character's home is not always written on their own record. A residential unit or a
  // residential environment lists its own occupants, and that assignment IS the residence:
  // somebody living in a dormitory, a World apartment or a shared residence is housed by the
  // record that houses them. They are sent home by it, and are never required to have a home
  // field filled in first. Care and custody placements are not residences and are excluded —
  // a patient room or a cell never becomes where somebody lives.
  const assignedResidence = Object.values(locationMap || {}).find((loc) => {
    if (!loc || !loc.id) return false;
    if (loc.id === character.current_home_location_id) return false;
    const cat = String(loc.category || '').toLowerCase();
    if (cat === 'medical' || cat === 'jail_prison' || loc.is_confinement_facility === true) return false;
    return occupiesLivingSpaceAt(loc, character);
  });
  if (assignedResidence) return assignedResidence.id;
  return null;
}

/**
 * WHERE A RECOVERED PATIENT IS RELEASED TO.
 *
 * A discharge is an ARRIVAL, not a presence. The patient is lying in a hospital bed, so the
 * only question is whether the destination is theirs to live in — never whether they are
 * already standing inside their own room there. Resolving the destination through the
 * presence rule (isInOwnLivingSpace, which requires a recorded presence space) refused every
 * discharge into a property that holds residences: the person's own unit inside the Vacation
 * Home was judged invalid because they were not in it, the resolution then fell through to
 * "the place they already are" — the hospital — and the discharge gate correctly refused a
 * destination that was the facility itself. The stay could never end, no reason was ever
 * shown to anyone, and the same refusal repeated on every tick.
 *
 * Nothing is invented here: only an accommodation the person's own record already
 * establishes inside the destination counts, exactly as the discharge commit reads it.
 */
export function resolveDischargeResidenceId(character, locationMap) {
  if (!character) return null;
  const currentId = character.resolved_current_location_id || null;

  const eligible = (id) => {
    if (!id || id === currentId) return false;
    const loc = locationMap?.[id];
    if (!loc) return false;
    const category = String(loc.category || '').toLowerCase();
    if (category === 'medical' || category === 'jail_prison' || loc.is_confinement_facility === true) return false;
    // Their own living space inside the property is what makes it theirs to arrive in.
    if (ownLivingSpaceOf(loc, character)?.space_id) return true;
    // A property holding residences is not available to someone with no accommodation in it.
    const units = Array.isArray(loc.residential_units) ? loc.residential_units : [];
    const envs = Array.isArray(loc.environments) ? loc.environments : [];
    if (units.length > 0 || envs.some((e) => e?.type === 'residential')) return false;
    return isValidSleepLocationForCharacter(loc, character);
  };

  // The Vacation designation is the user's authority, exactly as it is for sleep and
  // return-home: a person on vacation is released into the vacation, never to their
  // permanent residence.
  if (character.vacation_mode === true) {
    if (eligible(character.vacation_home_location_id)) return character.vacation_home_location_id;
    const vacIds = Array.isArray(character.vacation_location_ids) ? character.vacation_location_ids : [];
    const inVacation = vacIds.find((id) => eligible(id));
    if (inVacation) return inVacation;
  }

  for (const id of [character.temporary_housing_location_id, character.current_home_location_id, character.home_location_id]) {
    if (eligible(id)) return id;
  }
  return null;
}