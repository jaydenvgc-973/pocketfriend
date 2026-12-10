import { isCharacterHome } from "@/lib/travelAvailability";
import { isExplicitCampusResident } from "@/lib/campusResidencyResolver";
import { getGenericUnitKind } from "@/lib/genericParentLocation";
import { getCommunalSpaceBySpaceId, getCommunalSpaceZoneName } from "@/lib/communalSpaces";

/**
 * UNIT ASSIGNMENTS (apartments, patient rooms, prison cells)
 *
 * A property with internal spaces is ONE location whose `residential_units` array —
 * already maintained by the Places page — describes the spaces inside it: apartments in
 * a building, patient rooms in a hospital or clinic, cells in a prison or jail.
 *
 * The facility is the location; the unit is the assigned space; a zone is a room inside
 * the facility and stays shared across all units.
 *
 * Nothing here creates, reassigns, or infers an assignment. It only reads what Places stores.
 */

const UNIT_NAME_COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Alphabetical + natural numerical order: Unit 2 before Unit 10, A2 before A10, Room 100 before Room 110. */
export function compareUnitNames(a, b) {
  return UNIT_NAME_COLLATOR.compare(a?.unit_name || '', b?.unit_name || '');
}

/** The same units in display order — never renamed, never reordered in storage. */
export function sortUnits(units = []) {
  return [...units].sort(compareUnitNames);
}

export function getResidentialUnits(location) {
  return sortUnits((location?.residential_units || []).filter((u) => u?.unit_id && u?.unit_name));
}

const UNIT_KINDS = {
  home: {
    label: "Apartment",
    plural: "Apartments",
    heading: "Apartment",
    none: "Whole building",
    unassigned: "No apartment assigned",
    placeholder: "e.g. Apartment 1, Unit 4B...",
    emptyHint: "Add residents to the building first, then create apartments to organize them.",
    contextNoun: "building",
  },
  medical: {
    label: "Room",
    plural: "Patient Rooms",
    heading: "Patient Room",
    none: "Whole facility",
    unassigned: "No room assigned",
    placeholder: "e.g. 204, ICU-3...",
    emptyHint: "Patients hospitalized at this facility can be assigned to a patient room.",
    contextNoun: "facility",
  },
  jail_prison: {
    label: "Cell",
    plural: "Cells",
    heading: "Cell",
    none: "Whole facility",
    unassigned: "No cell assigned",
    placeholder: "e.g. B2, Cellblock C...",
    emptyHint: "Incarcerated characters at this facility can be assigned to a cell.",
    contextNoun: "facility",
  },
  hotel: {
    label: "Room",
    plural: "Rooms / Units",
    heading: "Room / Unit",
    none: "Whole property",
    unassigned: "No room assigned",
    placeholder: "e.g. Room 101, Unit 4B...",
    emptyHint: "Add guests to the hotel first, then create rooms to organize them.",
    contextNoun: "hotel",
  },
  school: {
    label: "Room",
    plural: "Dorm Rooms / Apartments",
    heading: "Dorm Room / Apartment",
    none: "Whole school",
    unassigned: "No dorm room assigned",
    placeholder: "e.g. Dorm A1, Apartment 101...",
    emptyHint: "Create a dorm room or apartment, then assign students to it.",
    contextNoun: "school",
  },
};

/**
 * How this property's internal spaces are named. Unknown categories fall back to apartments.
 * A Generic parent names its spaces for the child categories it contains, while the
 * parent's own whole-space row describes the parent itself (Whole city, Whole property).
 */
export function getUnitKind(location) {
  const category = location?.category;
  if (category === "generic") return getGenericUnitKind(location);
  return UNIT_KINDS[category] || UNIT_KINDS.home;
}

/**
 * Which facilities carry internal unit assignments.
 * Residential buildings, hospitals/clinics, prisons/jails, and schools with student housing.
 * A Generic parent carries the spaces the user actually configured inside it — an apartment
 * building's apartments, a hospital's patient rooms — so those spaces are reachable too.
 * Everything else is unchanged, and a school only has housing when its own record defines it.
 */
export function supportsUnitAssignments(location) {
  if (location?.category === "generic") return getResidentialUnits(location).length > 0;
  // A hotel's rooms and suites are individual residences of the property — they are
  // assignable, visitable spaces exactly like an apartment in a building.
  return ["home", "medical", "jail_prison", "school", "hotel"].includes(location?.category);
}

/** The units of a location that can actually be assigned and visited, or [] when it has none. */
export function getAssignableUnits(location) {
  return supportsUnitAssignments(location) ? getResidentialUnits(location) : [];
}

/**
 * A dorm room or apartment at a school is where a student LIVES, not a business: the
 * school's operating hours never close it — the same principle an accessible residential
 * environment already uses. Every other space keeps its existing hours behavior.
 */
export function isStudentHousingSpace(location, unitId) {
  return location?.category === "school" && !!getUnitById(location, unitId);
}

/**
 * WHO MAY LIVE IN A SCHOOL'S STUDENT HOUSING.
 *
 * Only two things make a character an eligible residential occupant of a SPECIFIC school:
 *   1. an active enrollment at that school with campus residency explicitly on
 *      (the existing campusResidencyResolver rule), or
 *   2. that school already set as the character's established home.
 *
 * Being enrolled without campus residency, attending classes, being one of the user's
 * characters, or having no apartment elsewhere never qualifies anyone. This is the same
 * location-specific residency test a residence uses — the school is simply the property.
 */
export function isEligibleSchoolHousingResident(character, location) {
  if (!character?.id || !location || location.category !== "school") return false;
  if (character.current_home_location_id === location.id) return true;
  return isExplicitCampusResident(character, location.id, location);
}

/**
 * WHETHER A SPACE ASSIGNMENT IS STILL ACTIVE.
 *
 * An apartment in a residence is a standing arrangement and always stands.
 * A patient room and a prison cell are TEMPORARY: they exist only while that
 * character is actually hospitalized or incarcerated at that facility. The moment
 * the stay ends — discharged, released — the assignment has ended on its own. No
 * clock, sweep, or extra process is involved: the status the release/discharge
 * authority already wrote is the whole rule.
 *
 * ESTABLISHED HOME — LIVING THERE IS NOT THE STAY ENDING.
 * A facility listed as the character's home (current_home_location_id) makes that space
 * where they live, so it is never read as lapsed and never pruned from the property just
 * because a status field is not set. This only protects the SPACE. It never writes,
 * clears, or extends patient or inmate status: a home hospital or jail keeps the
 * character a patient or inmate exactly as before, and an actual discharge or release
 * still runs its established authority, which frees the room or cell as it always has.
 */
export function isTemporaryUnitAssignmentActive(location, character) {
  if (!location || !character) return false;
  // Home space stands on its own — never removed because the facility is their home.
  if (character.current_home_location_id && character.current_home_location_id === location.id) return true;
  if (location.category === "medical") {
    if (character.resolved_presence_status !== "hospitalized") return false;
    return !character.resolved_current_location_id || character.resolved_current_location_id === location.id;
  }
  if (location.category === "jail_prison") {
    const confined = character.is_jailed === true
      || ["incarcerated", "confined"].includes(character.resolved_presence_status);
    if (!confined) return false;
    const facilityId = character.incarceration_facility_id || character.resolved_current_location_id;
    return !facilityId || facilityId === location.id;
  }
  return true;
}

/**
 * The assigned occupants whose assignment still stands. A character whose stay has
 * ended is gone from the room/cell, so the space is free to be assigned again —
 * the space itself, and everyone else in it, are untouched. An id whose character
 * record is not loaded is never dropped: reading can never erase an assignment.
 */
export function getActiveUnitOccupantIds(location, unit, characters = []) {
  const byId = new Map((characters || []).map((c) => [c.id, c]));
  return [...new Set(unit?.occupant_character_ids || [])].filter((id) => {
    const c = byId.get(id);
    // An id whose character record is not loaded is never dropped: reading can never
    // erase an assignment it cannot verify.
    if (!c) return true;
    return isTemporaryUnitAssignmentActive(location, c);
  });
}

/**
 * THE ZONE THAT IDENTIFIES THIS SPACE.
 *
 * A room or cell identifies WHICH space inside a facility; the zone identifies WHAT KIND
 * of space. A hospital's patient room is shown by its existing "Patient Room" zone and a
 * jail's cell by its existing "Cell" zone — the facility's own zone references and images,
 * never a per-room zone. Returns null when the facility has no such zone (and for every
 * other kind of property, which keeps its current behavior).
 */
export function getUnitZoneName(location, unitId = null) {
  const zones = (location?.zones || []).map((z) => z?.zone_name).filter(Boolean);
  if (zones.length === 0) return null;
  // A Communal / Public Space is shown through its own room, never the property's.
  const communal = getCommunalSpaceBySpaceId(location, unitId);
  if (communal) return getCommunalSpaceZoneName(location, communal) || null;
  if (location.category === 'medical') return zones.find((z) => /patient room/i.test(z)) || null;
  if (location.category === 'jail_prison') {
    return zones.find((z) => /^cell$/i.test(z)) || zones.find((z) => /\bcell\b/i.test(z)) || null;
  }
  // A dorm room and an apartment are different residential spaces with their own reference
  // image. The zone is the one the user chose for that specific space — never inferred
  // from its name. No choice means the property's own default zone applies, unchanged.
  // A hotel room keeps the space the user chose for it, exactly like a dorm room, so a
  // visit opens on that room rather than on the hotel's default zone.
  if (location.category === 'school' || location.category === 'hotel') return getUnitById(location, unitId)?.zone_name || null;
  // A Generic parent's spaces keep the zone each one was given in Places.
  if (location.category === 'generic') return getUnitById(location, unitId)?.zone_name || null;
  return null;
}

export function getUnitById(location, unitId) {
  if (!unitId) return null;
  return getResidentialUnits(location).find((u) => u.unit_id === unitId) || null;
}

/**
 * Whether a person is physically inside this facility right now.
 *
 * A residence: home presence, from the existing home check.
 * A hospital or correctional facility: the location itself must say the character is there.
 * A status alone (hospitalized / jailed) never places someone in a specific building, so an
 * unknown location falls back to the status only when no location is recorded at all.
 */
export function isCharacterInFacilitySpace(location, character) {
  if (!location || !character) return false;
  if (["deceased", "deleted", "merged"].includes(character.life_status)) return false;
  if (["deceased", "deleted", "merged"].includes(character.status)) return false;

  const category = location.category;
  if (category === "home" || category === "hotel") {
    if (character.current_home_location_id && character.current_home_location_id !== location.id) return false;
    return isCharacterHome(character);
  }

  // A student lives in their dorm room or apartment while they are at the school. Anywhere
  // else — class in another building, a trip — their recorded location says so.
  if (category === "school") {
    if (character.resolved_current_location_id) return character.resolved_current_location_id === location.id;
    return character.current_home_location_id === location.id && isCharacterHome(character);
  }

  if (character.resolved_current_location_id) return character.resolved_current_location_id === location.id;
  if (category === "medical") return character.resolved_presence_status === "hospitalized";
  if (category === "jail_prison") {
    return character.is_jailed === true || ["incarcerated", "confined"].includes(character.resolved_presence_status);
  }
  return false;
}

/**
 * The occupant IDs of a unit who are assigned to it AND actually present in that space
 * right now. A patient in another room, or an inmate in another cell, is never included:
 * being in the same facility is not being in this room.
 */
export function getUnitPresentOccupantIds(location, unitId, characters = []) {
  const unit = getUnitById(location, unitId);
  if (!location || !unit) return [];
  const byId = new Map((characters || []).map((c) => [c.id, c]));
  const present = [...new Set(unit.occupant_character_ids || [])].filter((id) => {
    const c = byId.get(id);
    if (!c) return false;
    return isCharacterInFacilitySpace(location, c);
  });
  // PHYSICAL PRESENCE IS NOT AN ASSIGNMENT. A person whose own presence record names this
  // space is in it — visiting a friend's apartment, a hotel room, a suite — whether or not
  // they live there. Nobody is added from an assignment alone.
  (characters || []).forEach((c) => {
    if (!c?.id) return;
    if (c.presence_space_id === unit.unit_id && c.presence_space_location_id === location.id && !present.includes(c.id)) {
      present.push(c.id);
    }
  });
  return present;
}

/** The apartment / room / cell a character is assigned to in this property, if any. */
export function getUnitForCharacter(location, characterId) {
  if (!location || !characterId) return null;
  return getResidentialUnits(location).find((u) => (u.occupant_character_ids || []).includes(characterId)) || null;
}

/**
 * A space is shown by the name the user gave it in Places — exactly as stored.
 * Nothing is ever prefixed onto it: a suite named "S1" reads "S1", never "Apartment S1",
 * and its own Type (Suite, Room) is never forced onto the front of the name.
 */
export function getUnitLabel(unitName) {
  return unitName || "";
}