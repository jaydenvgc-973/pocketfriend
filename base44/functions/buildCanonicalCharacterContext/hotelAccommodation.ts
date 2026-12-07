/**
 * HOTEL ACCOMMODATION TRUTH — the rooms this hotel actually has, right now.
 *
 * A hotel's staff speak from the property's real records: the rooms and suites the user
 * configured inside the hotel, and who is staying in them at this moment. Nothing is
 * invented. A room that does not exist is never mentioned as one, and a room that is
 * occupied, full or locked is never offered as available.
 *
 * Read from the place the character is actually at (`current_place`), which already carries
 * its workplaces, its living spaces and its per-space assignment map.
 */

const MAX_OCCUPANTS = 3;

const isHotel = (workplace) => {
  if (!workplace) return false;
  if (String(workplace.business_category || '').toLowerCase() === 'hotel') return true;
  return (workplace.business_types || []).some((t) => String(t?.category || '').toLowerCase() === 'hotel');
};

function readStays(context, unitId) {
  const raw = (context || {})[`hotel_stay:${unitId}`];
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((s) => s?.check_out_at && new Date(s.check_out_at).getTime() > Date.now()) : [];
  } catch {
    return [];
  }
}

const easternTime = () => new Date().toLocaleTimeString('en-US', {
  timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hour12: true,
});

export function hotelAccommodationBlock(place) {
  if (!place || !Array.isArray(place.workplaces)) return '';
  const hotels = place.workplaces.filter(isHotel);
  if (hotels.length === 0) return '';

  const context = place.resident_housing_context || {};
  const sections = [];

  hotels.forEach((hotel) => {
    const rooms = (place.residential_units || []).filter(
      (u) => String(context[`workplace_ref:${u.unit_id}`] || '') === hotel.workplace_id
    );
    if (rooms.length === 0) return;

    const lines = rooms.map((unit) => {
      const guests = readStays(context, unit.unit_id);
      const locked = String(context[`unit_lock:${unit.unit_id}`] || '') === 'true';
      const type = unit.residence_type ? `${unit.residence_type}` : 'Room';
      const condition = locked
        ? 'locked against new assignments'
        : guests.length === 0
          ? 'available'
          : guests.length >= MAX_OCCUPANTS
            ? `full — ${guests.length} of ${MAX_OCCUPANTS} guests staying`
            : `${guests.length} of ${MAX_OCCUPANTS} guests staying (${guests.map((g) => g.name || 'a guest').join(', ')})`;
      return `- ${unit.unit_name} · ${type} · ${condition}`;
    });

    sections.push(
      `The rooms of ${hotel.name?.trim() || 'this hotel'} that actually exist:\n${lines.join('\n')}`
    );
  });

  if (sections.length === 0) return '';

  return `
════════════════════════════════════
THIS HOTEL'S ACTUAL ACCOMMODATIONS (authoritative — current as of ${easternTime()} Eastern)
════════════════════════════════════
${sections.join('\n\n')}

This is what exists. Speak about rooms from this list only.
- Never invent a room, a room number, a room type, a price or an availability.
- A room shown as occupied, full or locked is NOT available for check-in, and you must not offer it.
- If someone asks for a room that is not on this list, it does not exist here — say what does.
- Checking in happens through the hotel's own check-in, not through a claim in conversation.
Speaking about the rooms does not replace your own personality, manner and way of speaking.
════════════════════════════════════`;
}