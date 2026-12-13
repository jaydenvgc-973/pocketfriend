/**
 * hotelStay.js — a hotel's real guest accommodations.
 *
 * A hotel inside a property already owns real living spaces: the rooms and suites the user
 * configured on the property and designated as that hotel's. This file connects the Scenes
 * Check In action to those exact records. It creates nothing: no room, no availability, no
 * reservation. It reads the property's own `residential_units` and writes who is staying in
 * which one.
 *
 * WHO IS STAYING is kept in the same per-space map the property already uses for a
 * residence's own assignments (`resident_housing_context`):
 *
 *   hotel_stay:<unitId>   JSON [{ id, kind, name, check_in_at, check_out_at }]
 *
 * Each guest carries their own check-out instant, so one person leaving never ends another
 * person's stay, and an expired stay releases only its own guest. Characters are also
 * mirrored into the unit's existing `occupant_character_ids`, so every existing reader of a
 * residence (Who's Here, room lists, presence) sees the real occupants.
 */

import { livingSpacesOfWorkplace } from "./workplaceLivingSpaces.js";
import { isResidenceLocked } from "./residenceAssignmentLock.js";

/** The most people one hotel accommodation may hold — the user included. */
export const MAX_HOTEL_OCCUPANTS = 3;

export const hotelStayKey = (unitId) => `hotel_stay:${unitId}`;

/**
 * PRIVATE REMAINDER — the booking account's own choice about a room's unoccupied space.
 *
 * Capacity, occupancy and availability are three different things. A room for three holding
 * two people has one space free; the account that booked it may reserve that space so no
 * other account can take it. Nothing is written as an occupant: this is a privacy choice,
 * not a guest, and the room's maximum occupancy never changes.
 *
 *   hotel_private:<unitId>   JSON { enabled, booked_by, set_at }
 *
 * It lasts exactly as long as the reservation that set it. When that room's stays are gone
 * the choice is cleared, so it never carries into a later, unrelated reservation.
 */
export const hotelPrivacyKey = (unitId) => `hotel_private:${unitId}`;

export function readUnitPrivacy(context, unitId) {
  if (!unitId) return null;
  const raw = (context || {})[hotelPrivacyKey(unitId)];
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return { enabled: parsed.enabled === true, booked_by: String(parsed.booked_by || "").toLowerCase() || null };
  } catch {
    return null;
  }
}

export function writeUnitPrivacy(context, unitId, value) {
  const next = { ...(context || {}) };
  if (!unitId) return next;
  if (value && value.enabled) next[hotelPrivacyKey(unitId)] = JSON.stringify({ enabled: true, booked_by: value.booked_by || null, set_at: new Date().toISOString() });
  else delete next[hotelPrivacyKey(unitId)];
  return next;
}

/** The account that booked this room — the earliest active stay's booking account. */
export function bookingAccountOf(context, unitId, now = Date.now()) {
  const stays = activeGuestsOf(context, unitId, now);
  const withOwner = stays.filter((s) => s.booked_by);
  if (withOwner.length === 0) return null;
  return withOwner
    .slice()
    .sort((a, b) => new Date(a.check_in_at || 0) - new Date(b.check_in_at || 0))[0]
    .booked_by.toLowerCase();
}

/** Whether this viewer may use the room's remaining space. */
export function mayUseRemainingSpace(context, unitId, viewerEmail) {
  const privacy = readUnitPrivacy(context, unitId);
  if (!privacy?.enabled) return true;
  const email = String(viewerEmail || "").toLowerCase();
  if (!email) return false;
  return email === privacy.booked_by;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** True when this business is a hotel. */
export function isHotelWorkplace(workplace) {
  if (!workplace) return false;
  if (String(workplace.business_category || "").toLowerCase() === "hotel") return true;
  return (workplace.business_types || []).some((t) => String(t?.category || "").toLowerCase() === "hotel");
}

/** Every hotel this property contains. */
export function hotelWorkplacesOf(location) {
  return (location?.workplaces || []).filter(isHotelWorkplace);
}

/**
 * The hotel this scene is standing in: the one whose own spaces include the active zone,
 * otherwise the property's only hotel. Two hotels with no zone match stays undecided.
 */
export function hotelWorkplaceFor(location, activeZone) {
  const hotels = hotelWorkplacesOf(location);
  if (hotels.length === 0) return null;
  const zone = String(activeZone || "").trim().toLowerCase();
  if (zone) {
    const inZone = hotels.find((h) =>
      (h.zone_names || []).some((z) => String(z).trim().toLowerCase() === zone)
    );
    if (inZone) return inZone;
  }
  return hotels.length === 1 ? hotels[0] : null;
}

/** The real living spaces of this hotel, in their existing order. */
export function hotelRoomsOf(location, workplace) {
  if (!location || !workplace?.workplace_id) return [];
  return livingSpacesOfWorkplace(location.residential_units || [], location.resident_housing_context || {}, workplace.workplace_id);
}

/** The stay registry of one room. */
export function readUnitStays(context, unitId) {
  if (!unitId) return [];
  const raw = (context || {})[hotelStayKey(unitId)];
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((s) => s && s.id && s.check_out_at) : [];
  } catch {
    return [];
  }
}

/** The same map with one room's registry written (an empty list clears it). */
export function writeUnitStays(context, unitId, stays) {
  const next = { ...(context || {}) };
  if (!unitId) return next;
  if (stays && stays.length > 0) next[hotelStayKey(unitId)] = JSON.stringify(stays);
  else delete next[hotelStayKey(unitId)];
  return next;
}

/** A stay that has not reached its own check-out instant. */
export function isStayActive(stay, now = Date.now()) {
  if (!stay?.check_out_at) return false;
  const end = new Date(stay.check_out_at).getTime();
  return Number.isFinite(end) && end > now;
}

/** Everyone currently staying in one room — expired stays are already gone. */
export function activeGuestsOf(context, unitId, now = Date.now()) {
  return readUnitStays(context, unitId).filter((s) => isStayActive(s, now));
}

/**
 * Every room of this hotel with its real current condition. A room is offered only when it
 * is not full, is not locked against additional assignments, and is not occupied by someone
 * else's stay that leaves no space.
 */
export function hotelRoomsWithAvailability(location, workplace, now = Date.now(), viewerEmail = null) {
  const context = location?.resident_housing_context || {};
  return hotelRoomsOf(location, workplace).map((unit) => {
    const guests = activeGuestsOf(context, unit.unit_id, now);
    const locked = isResidenceLocked(context, unit.unit_id);
    const free = Math.max(0, MAX_HOTEL_OCCUPANTS - guests.length);
    const privacy = readUnitPrivacy(context, unit.unit_id);
    const privateToOthers = !!privacy?.enabled && !!viewerEmail
      && String(viewerEmail).toLowerCase() !== privacy.booked_by;
    return {
      unit,
      guests,
      locked,
      free,
      privacy,
      bookingAccount: bookingAccountOf(context, unit.unit_id, now),
      privateToOthers,
      available: !locked && free > 0 && !privateToOthers,
    };
  });
}

/** The destination this hotel sits in: the place itself, or the Destination whose City it is. */
export function destinationOfHotel(location, allLocations = []) {
  if (!location) return null;
  if (location.location_type === "destination") return location;
  const city = String(location.city || "").trim().toLowerCase();
  if (city) {
    const match = (allLocations || []).find(
      (l) => l.location_type === "destination" && String(l.name || "").trim().toLowerCase() === city
    );
    if (match) return match;
  }
  return location;
}

/** The stay instant for a chosen number of nights, counted from now. */
export function stayEndFor(nights, now = Date.now()) {
  const count = Math.max(1, Math.min(30, Math.round(Number(nights) || 1)));
  return new Date(now + count * DAY_MS).toISOString();
}

/** The existing Vacation Mode duration: one day beyond the hotel stay. */
export function vacationEndFor(checkOutAt) {
  const end = new Date(checkOutAt).getTime();
  return new Date(end + DAY_MS).toISOString();
}

/**
 * Everything a confirmed Check In changes, computed before anything is written.
 * The room, its occupants and its availability are the property's real records.
 */
export function buildCheckInPlan({ location, workplace, unit, nights, participants, allLocations = [], now = Date.now() }) {
  const context = location?.resident_housing_context || {};
  const existing = activeGuestsOf(context, unit.unit_id, now);
  const incoming = (participants || []).filter((p) => p && p.id);
  const checkOutAt = stayEndFor(nights, now);
  const destination = destinationOfHotel(location, allLocations);

  const stays = [
    ...existing,
    ...incoming.map((p) => ({
      id: p.id,
      kind: p.isUser ? "user" : "character",
      name: p.name || "",
      check_in_at: new Date(now).toISOString(),
      check_out_at: checkOutAt,
    })),
  ];

  const characterIds = new Set(incoming.filter((p) => !p.isUser).map((p) => p.id));
  const residentialUnits = (location.residential_units || []).map((u) =>
    u.unit_id === unit.unit_id
      ? { ...u, occupant_character_ids: [...new Set([...(u.occupant_character_ids || []), ...characterIds])] }
      : u
  );

  return {
    checkOutAt,
    vacationEndAt: vacationEndFor(checkOutAt),
    hotelName: workplace?.name?.trim() || location?.name || "the hotel",
    unitName: unit?.unit_name || "the room",
    destinationName: destination?.name || location?.name || "",
    destinationId: destination?.id || location?.id || "",
    locationPatch: {
      residential_units: residentialUnits,
      resident_housing_context: writeUnitStays(context, unit.unit_id, stays),
    },
    // Every character checking in keeps their own existing Vacation Mode configuration.
    characterIds: [...characterIds],
    vacation: {
      destinationId: destination?.id || location?.id || "",
      homeLocationId: location?.id || "",
      unitId: unit.unit_id,
    },
    userStay: incoming.some((p) => p.isUser)
      ? {
          location_id: location?.id || "",
          location_name: location?.name || "",
          destination_id: destination?.id || "",
          destination_name: destination?.name || "",
          hotel_name: workplace?.name?.trim() || location?.name || "",
          workplace_id: workplace?.workplace_id || "",
          unit_id: unit.unit_id,
          unit_name: unit?.unit_name || "",
          check_in_at: new Date(now).toISOString(),
          check_out_at: checkOutAt,
          source: "scenes_check_in",
        }
      : null,
  };
}

/**
 * Removing guests from a room — a real departure, an individual check-out, or the natural
 * end of a stay. Only the named people are released; everyone else keeps their own stay.
 */
export function buildReleasePlan({ location, guestIds, unitId = null, now = Date.now() }) {
  const ids = new Set((guestIds || []).filter(Boolean));
  const context = location?.resident_housing_context || {};
  let nextContext = { ...context };
  const releasedUnitIds = [];
  const released = [];

  (location?.residential_units || []).forEach((unit) => {
    if (unitId && unit.unit_id !== unitId) return;
    const stays = readUnitStays(context, unit.unit_id);
    if (stays.length === 0) return;
    const keep = stays.filter((s) => !ids.has(s.id));
    if (keep.length === stays.length) return;
    released.push(...stays.filter((s) => ids.has(s.id)));
    releasedUnitIds.push(unit.unit_id);
    nextContext = writeUnitStays(nextContext, unit.unit_id, keep.filter((s) => isStayActive(s, now)));
  });

  const residentialUnits = (location?.residential_units || []).map((u) =>
    releasedUnitIds.includes(u.unit_id)
      ? { ...u, occupant_character_ids: (u.occupant_character_ids || []).filter((id) => !ids.has(id)) }
      : u
  );

  return {
    released,
    locationPatch: { residential_units: residentialUnits, resident_housing_context: nextContext },
  };
}

/**
 * Stays whose own check-out instant has passed. The room stops being their accommodation
 * the moment the stay ends — the additional Vacation Mode day never extends it.
 */
export function expiredGuests(location, now = Date.now()) {
  const context = location?.resident_housing_context || {};
  const expired = [];
  (location?.residential_units || []).forEach((unit) => {
    readUnitStays(context, unit.unit_id).forEach((stay) => {
      if (!isStayActive(stay, now)) expired.push({ ...stay, unit_id: unit.unit_id });
    });
  });
  return expired;
}

/** True when this person is currently staying in one of this hotel's rooms. */
export function findActiveStay(location, workplace, personId, now = Date.now()) {
  if (!personId) return null;
  const rooms = hotelRoomsWithAvailability(location, workplace, now);
  for (const room of rooms) {
    const stay = room.guests.find((s) => s.id === personId);
    if (stay) return { ...stay, unit_id: room.unit.unit_id, unit_name: room.unit.unit_name };
  }
  return null;
}

/**
 * The stay this person currently holds anywhere in the given places, with the hotel and
 * destination it belongs to. Used by the Travel page and the destination reminder — it
 * reads the real registry, never a copy, and an expired stay is simply not found.
 */
export function findStayForPerson(locations, personId, now = Date.now()) {
  if (!personId) return null;
  for (const loc of locations || []) {
    const context = loc?.resident_housing_context || {};
    for (const unit of loc?.residential_units || []) {
      const stay = readUnitStays(context, unit.unit_id).find((s) => s.id === personId && isStayActive(s, now));
      if (!stay) continue;
      const hotel = hotelWorkplacesOf(loc).find((w) => w.workplace_id === readStayWorkplace(context, unit.unit_id)) || null;
      return {
        ...stay,
        unit_id: unit.unit_id,
        unit_name: unit.unit_name,
        location_id: loc.id,
        location_name: loc.name,
        hotel_name: hotel?.name?.trim() || loc.name,
        destination: destinationOfHotel(loc, locations),
      };
    }
  }
  return null;
}

/**
 * The exact space a person occupies at one place — their room, suite or unit — read from
 * the real stay registry. An active stay wins; otherwise the most recent stay there is
 * still the space they occupy while their presence remains at that place. Nothing is
 * copied and no second record is created.
 */
export function findSpaceForPerson(locations, personId, locationId, now = Date.now()) {
  if (!personId || !locationId) return null;
  const loc = (locations || []).find((l) => l.id === locationId);
  if (!loc) return null;
  const context = loc.resident_housing_context || {};
  let latest = null;
  for (const unit of loc.residential_units || []) {
    const stays = readUnitStays(context, unit.unit_id).filter((s) => s.id === personId);
    for (const stay of stays) {
      const active = isStayActive(stay, now);
      if (active) return { unit_id: unit.unit_id, unit_name: unit.unit_name, active: true };
      const at = new Date(stay.check_in_at || 0).getTime();
      if (!latest || at > latest.at) latest = { unit_id: unit.unit_id, unit_name: unit.unit_name, active: false, at };
    }
  }
  return latest ? { unit_id: latest.unit_id, unit_name: latest.unit_name, active: false } : null;
}

/** The hotel a room was designated to, when that designation is still on the record. */
function readStayWorkplace(context, unitId) {
  return String((context || {})[`workplace_ref:${unitId}`] || "");
}

/** A plain-language line describing what was actually established. */
export function checkInLine(plan, names) {
  const who = names?.length ? names.join(", ") : "the guest";
  return `${who} checked in to ${plan.unitName} at ${plan.hotelName}.`;
}