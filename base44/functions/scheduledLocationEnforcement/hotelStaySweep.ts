/**
 * HOTEL STAY SWEEP — the real end of a hotel stay, run by the app's existing scheduled
 * location enforcement. It adds no scheduler of its own: the sweep rides the automation
 * that already runs.
 *
 * Three things end here, and only for the people they actually apply to:
 *
 * 1. The ACCOMMODATION ends at its own check-out instant. Its occupants are released from
 *    that room (occupancy and availability update). The stay record is kept until the
 *    additional day has also passed, so the exact end instant stays known.
 *
 * 2. VACATION MODE ends one day after the accommodation. During that additional day the
 *    room is no longer the character's Vacation Home — the destination still is — and the
 *    character keeps living, moving and meeting their needs there. Once the additional day
 *    passes, the existing Vacation Mode fields are cleared and the app's established
 *    behavior restores their ordinary responsibilities.
 *
 * 3. An ACTUAL DEPARTURE releases that person's own stay — someone who is now physically
 *    outside the destination they were staying in. Visiting another place inside the
 *    destination is not a departure, and nobody else's stay is touched.
 *
 * Nobody is sent home by this sweep.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

function parseStays(raw) {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((s) => s && s.id && s.check_out_at) : [];
  } catch {
    return [];
  }
}

/** The Destination a place belongs to: itself, or the Destination whose name is its City. */
function destinationOfPlace(place, locations) {
  if (!place) return null;
  if (place.location_type === 'destination') return place;
  const city = String(place.city || '').trim().toLowerCase();
  if (!city) return null;
  return (locations || []).find(
    (l) => l.location_type === 'destination' && String(l.name || '').trim().toLowerCase() === city
  ) || null;
}

export async function sweepHotelStays(base44, ownerEmail, locations, characters) {
  const now = Date.now();
  const result = { released_guests: 0, rooms_updated: 0, vacation_homes_cleared: 0, vacations_ended: 0, departures_released: 0 };

  const placeById = {};
  for (const loc of locations || []) placeById[loc.id] = loc;
  const characterById = {};
  for (const char of characters || []) characterById[char.id] = char;

  // Every stay this owner's rooms hold, with its own end instant per person.
  const stayEnds = {};
  const perLocation = [];

  for (const loc of locations || []) {
    const context = loc.resident_housing_context || {};
    const roomStates = [];
    for (const unit of loc.residential_units || []) {
      const key = `hotel_stay:${unit.unit_id}`;
      const stays = parseStays(context[key]);
      if (stays.length === 0) continue;
      for (const stay of stays) {
        const end = new Date(stay.check_out_at).getTime();
        if (Number.isFinite(end) && (!stayEnds[stay.id] || end > stayEnds[stay.id])) stayEnds[stay.id] = end;
      }
      roomStates.push({ unit, key, stays });
    }
    if (roomStates.length > 0) perLocation.push({ loc, context, roomStates });
  }

  // ── 1. Vacation Mode: the room stops being the Vacation Home when its stay ends; the
  //      Vacation Mode itself ends one day later. Both use the character's own existing
  //      Vacation Mode fields — no parallel vacation system is introduced.
  for (const char of characters || []) {
    if (char?.vacation_mode !== true) continue;
    if (!char.vacation_home_unit_id) continue;
    const end = stayEnds[char.id];
    if (!end) continue;
    if (now < end) continue;
    if (now < end + DAY_MS) {
      await base44.asServiceRole.entities.Character.update(char.id, { vacation_home_unit_id: "" });
      result.vacation_homes_cleared++;
      continue;
    }
    await base44.asServiceRole.entities.Character.update(char.id, {
      vacation_mode: false,
      vacation_home_location_id: "",
      vacation_home_unit_id: "",
      vacation_location_ids: [],
    });
    result.vacations_ended++;
  }

  // ── 3 (computed before the room patch): who has actually left the destination.
  const departedByUnit = {};
  for (const { loc, roomStates } of perLocation) {
    const destination = destinationOfPlace(loc, locations);
    if (!destination) continue;
    for (const { unit, stays } of roomStates) {
      for (const stay of stays) {
        if (stay.kind !== 'character') continue;
        const char = characterById[stay.id];
        if (!char || !char.resolved_current_location_id) continue;
        const here = placeById[char.resolved_current_location_id];
        if (!here) continue;
        const hereDestination = here.id === destination.id ? destination : destinationOfPlace(here, locations);
        if ((hereDestination?.id || null) === destination.id) continue;
        (departedByUnit[unit.unit_id] = departedByUnit[unit.unit_id] || new Set()).add(stay.id);
      }
    }
  }

  // ── 2. The accommodation itself: occupants released at their own end instant or on an
  //      actual departure, and the room becomes available again. Nothing is extended.
  for (const { loc, context, roomStates } of perLocation) {
    let patchUnits = null;
    const patchContext = { ...context };
    let changed = false;

    for (const { unit, key, stays } of roomStates) {
      const departed = departedByUnit[unit.unit_id] || new Set();
      const releasedIds = new Set([
        ...stays.filter((s) => new Date(s.check_out_at).getTime() <= now).map((s) => s.id),
        ...stays.filter((s) => departed.has(s.id)).map((s) => s.id),
      ]);
      if (releasedIds.size === 0) continue;

      const retained = stays.filter((s) =>
        !departed.has(s.id) && new Date(s.check_out_at).getTime() + DAY_MS > now
      );

      result.released_guests += releasedIds.size;
      result.departures_released += [...departed].length;
      changed = true;

      if (retained.length > 0) patchContext[key] = JSON.stringify(retained);
      else delete patchContext[key];

      const base = patchUnits || loc.residential_units || [];
      patchUnits = base.map((u) => (u.unit_id === unit.unit_id
        ? { ...u, occupant_character_ids: (u.occupant_character_ids || []).filter((id) => !releasedIds.has(id)) }
        : u));
    }

    if (!changed) continue;

    await base44.asServiceRole.entities.LocationReference.update(loc.id, {
      residential_units: patchUnits || loc.residential_units || [],
      resident_housing_context: patchContext,
    });
    result.rooms_updated++;
  }

  return result;
}