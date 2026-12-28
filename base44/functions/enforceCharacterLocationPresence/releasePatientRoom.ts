/**
 * releasePatientRoom — a discharged patient no longer occupies the room their admission
 * placed them in.
 *
 * A successful discharge moves the patient to their residence. Leaving them listed as an
 * active occupant of the hospital room would make one person simultaneously a patient in a
 * room and at home, which contradicts the discharge that just happened and keeps the room
 * unavailable to the next patient.
 *
 * This removes ONLY this patient's own occupancy of the medical facility they are leaving.
 * It never deletes the room, never touches another occupant, never changes anyone's
 * residence and never edits a location that is not the facility being discharged from.
 * A rejected or failed discharge never reaches here, so the room stays theirs while they
 * remain admitted.
 */
export async function releaseFormerPatientRoom(base44, character, committed) {
  if (!character) return null;
  // Only a patient leaving an admission qualifies.
  if (character.resolved_presence_status !== 'hospitalized') return null;
  const fromLocId = character.resolved_current_location_id;
  const toLocId = committed?.resolved_current_location_id || null;
  const toStatus = committed?.resolved_presence_status || null;
  if (!fromLocId || fromLocId === 'rabbit_hole') return null;
  // Still admitted, or committed to the same place: nothing was released.
  if (toStatus === 'hospitalized' || fromLocId === toLocId) return null;

  let facility = null;
  try {
    const rows = await base44.asServiceRole.entities.LocationReference.filter({ id: fromLocId });
    facility = (rows || [])[0] || null;
  } catch (_) {
    return null;
  }
  if (!facility) return null;
  if (String(facility.category || '').toLowerCase() !== 'medical') return null;

  const units = Array.isArray(facility.residential_units) ? facility.residential_units : [];
  const heldUnitIds = units
    .filter((u) => (u?.occupant_character_ids || []).includes(character.id))
    .map((u) => u.unit_id);
  if (heldUnitIds.length === 0) return null;

  const updated = units.map((u) => ({
    ...u,
    occupant_character_ids: (u?.occupant_character_ids || []).filter((id) => id !== character.id),
  }));
  try {
    await base44.asServiceRole.entities.LocationReference.update(facility.id, { residential_units: updated });
  } catch (_) {
    return null;
  }
  return { released_from: facility.id, unit_ids: heldUnitIds };
}