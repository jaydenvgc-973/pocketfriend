/**
 * institutionalStatus — the one rule for what a person is at an institution.
 *
 * A patient in a hospital room and an inmate in a cell are not "staying" anywhere: their own
 * authoritative status names what they are, and that status outranks the generic wording of an
 * overnight accommodation — including the room or cell they occupy, which would otherwise read
 * as an ordinary stay.
 *
 * Only the established fields decide it: is_jailed, the incarcerated / confined presence
 * statuses, incarceration_facility_id, house_arrest_active, and the hospitalized presence
 * status. Nothing is inferred from simply being at a facility, so an employee, a visitor or
 * anyone there for another reason keeps their own designation. The status only applies at the
 * facility the person is actually held or treated at, so nobody is labelled an inmate or a
 * patient anywhere else.
 *
 * It reads, and never writes: the moment the existing release or discharge authority changes
 * the character's status, the designation changes with it.
 */

const INCARCERATED = "incarcerated";
const HOSPITALIZED = "hospitalized";

export function resolveInstitutionalStatus(character, location = null, resolvedStatus = null) {
  const status = resolvedStatus || character?.resolved_presence_status || null;
  if (!status && character?.is_jailed !== true) return null;

  const locationId = location?.id || null;
  const category = String(location?.category || "").toLowerCase();

  // ── HELD AT A CORRECTIONAL FACILITY ──────────────────────────────────────
  // A sentence, a pre-trial hold or any other established confinement: the person is in
  // custody wherever the facility's own record says they are being held.
  const held = character?.is_jailed === true || status === "incarcerated" || status === "confined";
  if (held) {
    const facilityId = character?.incarceration_facility_id
      || character?.resolved_current_location_id
      || null;
    if (facilityId) return locationId && facilityId !== locationId ? null : INCARCERATED;
    return category === "jail_prison" ? INCARCERATED : null;
  }

  // House arrest is served at a residence, never at a facility: it is its own status and is
  // never turned into incarceration here.
  if (character?.house_arrest_active === true) return null;

  // ── UNDER MEDICAL CARE ───────────────────────────────────────────────────
  if (status === HOSPITALIZED) {
    const facilityId = character?.resolved_current_location_id || null;
    if (facilityId) return locationId && facilityId !== locationId ? null : HOSPITALIZED;
    return category === "medical" ? HOSPITALIZED : null;
  }

  return null;
}