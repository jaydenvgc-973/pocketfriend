/**
 * resolveNoHomeFallback — the presence a character has when NO residence resolves.
 *
 * A PATIENT WITH NOWHERE TO GO IS STILL A PATIENT. A medical facility is nobody's residence:
 * when no home resolves and the person is standing in the facility that is treating them, their
 * presence is the hospitalization it actually is. Returning 'home' here produced
 * "Home at <hospital>" — a discharge with no destination — and the character card then read
 * "Away" because no valid home existed.
 *
 * Discharge still requires a resolved residence; until one exists the admission stands. Only the
 * invalid home-at-facility tuple (or an empty status) is healed, so a visitor ('visiting'),
 * someone working ('at_work') or at school ('at_school') at a hospital is never reclassified.
 */
export function resolveNoHomeFallback(character, locationMap) {
  const curLocId = character?.resolved_current_location_id || null;
  const curLoc = curLocId && locationMap ? locationMap[curLocId] : null;
  const subtypes = curLoc ? (Array.isArray(curLoc.subtype) ? curLoc.subtype : [curLoc.subtype].filter(Boolean)) : [];
  const isMedical = !!curLoc && (
    String(curLoc.category || '').toLowerCase() === 'medical'
    || String(curLoc.generic_type || '').toLowerCase() === 'hospital'
    || subtypes.some((s) => /hospital/i.test(String(s)))
  );
  const statusNow = character?.resolved_presence_status || '';
  if (isMedical && character?.current_home_location_id !== curLocId
      && ['', 'home', 'hospitalized'].includes(statusNow)) {
    return {
      resolved_current_location_id: curLocId,
      resolved_current_location_name: curLoc.name || character.resolved_current_location_name || 'Hospital',
      resolved_location_type: 'medical',
      resolved_presence_status: 'hospitalized',
      resolved_source_reason: 'institutional_home_patient',
    };
  }

  return {
    resolved_current_location_id: character?.resolved_current_location_id || null,
    resolved_current_location_name: character?.resolved_current_location_name || 'Off-screen',
    resolved_location_type: character?.resolved_location_type || 'home',
    resolved_presence_status: character?.resolved_presence_status || 'home',
    resolved_source_reason: 'no_mapped_home_valid_state',
  };
}