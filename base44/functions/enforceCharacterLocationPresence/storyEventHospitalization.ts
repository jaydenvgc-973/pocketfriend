/**
 * PARTICIPATION IS NOT A DISCHARGE — STORY EVENTS AND COURT APPEARANCES ALIKE.
 *
 * A hospitalized character may take part in a Story Event, and may attend a court proceeding,
 * under the existing rules: the venue authority places them at the venue for the event's own
 * window, and a summons commits their attendance at the courthouse. Either participation is
 * provisional. It never admits, treats or discharges anyone, and it never satisfies any of the
 * eight discharge requirements.
 *
 * The admission itself is untouched by participation. Admission gives a patient a room in a
 * medical facility, and only a discharge releases it — so while the participant is away, the
 * facility's own occupancy record is the durable evidence of where they belong. Once the
 * participation has passed they are put back there: hospitalized, at that facility, in that
 * patient room. They are never left Visiting or Away, and no discharge is ever implied.
 */
const PARTICIPATION_SOURCES = new Set([
  'story_event_venue',
  'government_event_attendance',
  'court_summons',
]);

/**
 * The facility that still holds this person's patient room.
 *
 * Read from the facility's own residential occupancy — the same assignment Travel, Who's Here
 * and Scenes already read. Nothing is guessed or invented. A medical facility the person
 * actually lives in is a residence, not an admission, and never qualifies: living somewhere is
 * not being treated there.
 */
export function findAssignedPatientFacility(character, locationMap) {
  if (!character?.id) return null;
  const residenceIds = [
    character.current_home_location_id,
    character.temporary_housing_location_id,
    character.vacation_home_location_id,
  ].filter(Boolean);
  for (const loc of Object.values(locationMap || {})) {
    if (String(loc?.category || '').toLowerCase() !== 'medical') continue;
    if (residenceIds.includes(loc.id)) continue;
    const units = Array.isArray(loc.residential_units) ? loc.residential_units : [];
    const unit = units.find((u) => (u?.occupant_character_ids || []).includes(character.id));
    if (!unit?.unit_id) continue;
    return {
      facility_id: loc.id,
      facility_name: loc.name || 'Hospital',
      space_id: unit.unit_id,
      space_name: unit.unit_name || null,
    };
  }
  return null;
}

/**
 * The admission restored once participation has ended, or null when there is nothing to
 * restore. During an active window the participant is at the event, so nothing happens.
 */
export function restoreHospitalizationAfterStoryEvent(character, locationMap, activeStoryEventVenue) {
  // During the active window the participant is at the event. Nothing to restore.
  if (activeStoryEventVenue) return null;
  // Only a record still carrying an ended participation has anything to undo.
  if (!PARTICIPATION_SOURCES.has(character?.resolved_source_reason)) return null;
  // A person who has died is not restored to a hospital bed.
  if (character?.life_status === 'deceased') return null;
  // A court proceeding that is still running is still participation. The event's own bounded
  // lock is the signal that it has not ended yet, so nobody is taken out of a hearing; once
  // the lock is released or expires, they go back to their care.
  const _proceedingLockActive = character?.presence_stay_lock === true
    && character?.presence_stay_lock_reason === 'government_event_attendance'
    && (!character?.presence_stay_lock_expires_at
      || Date.now() < new Date(character.presence_stay_lock_expires_at).getTime());
  if (_proceedingLockActive) return null;
  const patient = findAssignedPatientFacility(character, locationMap);
  if (!patient) return null;
  // Still admitted at their own facility — nothing was lost.
  if (character.resolved_presence_status === 'hospitalized'
      && character.resolved_current_location_id === patient.facility_id) {
    return null;
  }
  const now = new Date().toISOString();
  return {
    disposition: 'accepted',
    canonicalFields: {
      resolved_current_location_id: patient.facility_id,
      resolved_current_location_name: patient.facility_name,
      resolved_location_type: 'medical',
      resolved_presence_status: 'hospitalized',
      resolved_source_reason: 'medical_emergency',
      resolved_last_updated_at: now,
      story_event_venue_until: null,
      presence_space_id: patient.space_id,
      presence_space_name: patient.space_name,
      presence_space_location_id: patient.facility_id,
    },
    committed_result: {
      resolved_current_location_id: patient.facility_id,
      resolved_current_location_name: patient.facility_name,
      resolved_location_type: 'medical',
      resolved_presence_status: 'hospitalized',
      resolved_source_reason: 'medical_emergency',
    },
  };
}