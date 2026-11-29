import { isUnhousedLivingSpace } from "@/lib/unhousedLivingSpace";

/**
 * HOUSING DESTINATIONS — the living spaces Places already designates.
 *
 * This reads only what the Locations page already stores. It never infers that a place is
 * residential from its rooms, zones, beds or amenities, and it never treats a parent
 * property as a residence because something inside it is one.
 *
 * A space qualifies because of an existing designation:
 *   - its category is a conventional residence (home, hotel, shelter),
 *   - it carries residential units (apartments, dorm rooms, living spaces), or
 *   - it is designated an Unhoused Living Space.
 *
 * Hospitals and jails/prisons never qualify, whatever rooms they contain: their patient
 * rooms and cells belong to the existing hospitalization and incarceration systems.
 */

const NEVER_ELIGIBLE = new Set(["medical", "jail_prison"]);
const RESIDENTIAL_CATEGORIES = new Set(["home", "hotel", "shelter"]);

/** Whether this place is an eligible residential destination. */
export function isEligibleHousingDestination(loc) {
  if (!loc) return false;
  if (loc.is_confinement_facility) return false;
  if (NEVER_ELIGIBLE.has(loc.category)) return false;
  if (housingDwellings(loc).length > 0) return true;
  if (RESIDENTIAL_CATEGORIES.has(loc.category)) return true;
  return isUnhousedLivingSpace(loc);
}

/**
 * The dwellings inside a property, exactly as Places configured them: its residential
 * units and its residential environments. A parent property that holds them is offered as
 * a grouping only — the dwellings are what can be chosen.
 */
export function housingDwellings(loc) {
  const units = (loc?.residential_units || []).filter((u) => u?.unit_id && u?.unit_name);
  const environments = (loc?.environments || []).filter((e) => e?.id && e.type === "residential");
  return [
    ...units.map((u) => ({ unitId: u.unit_id, label: u.unit_name, unit: u })),
    ...environments.map((e) => ({ unitId: e.id, label: e.name, unit: e })),
  ];
}

/**
 * The people assigned to this living space — a specific dwelling when one is given, the
 * property itself otherwise. Assignment only: physical presence is never consulted, so a
 * resident at work or visiting elsewhere is still a resident here.
 */
export function housingResidentIds(loc, unit) {
  const ids = new Set();
  if (unit) {
    (unit.occupant_character_ids || []).forEach((id) => id && ids.add(id));
    return [...ids];
  }
  (loc?.resident_character_ids || []).forEach((id) => id && ids.add(id));
  (loc?.residents || []).forEach((r) => r?.character_id && ids.add(r.character_id));
  return [...ids];
}