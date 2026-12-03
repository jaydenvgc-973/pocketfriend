/**
 * spaceDesignations — a property's Access Point, and the City/District a World space sits in.
 *
 * Both are kept on the place itself, in the same per-space string map the property already
 * carries (`resident_housing_context`), the map zoneAssignments uses for per-person zones.
 * One record, one home, no parallel record and no second copy of the place:
 *
 *   access_point:<zoneName>     "true"     this zone is the property's point of entry
 *   district_ref:<spaceId>      zone name  the City/District this workspace or living space is in
 *
 * ACCESS POINT
 * A zone marked as the Access Point is where someone enters and leaves the property. It is
 * available on every place, not only Worlds. It is a designation only: it never renames,
 * moves, replaces, creates or removes a zone, and never changes what the place is.
 *
 * CITY/DISTRICT REFERENCE
 * Worlds only. The choices are the World's own zones — its existing City/District
 * references — so nothing is invented and no new list is kept. It describes the area a
 * workspace or living space sits in; it never renames the World, never changes the World's
 * or another space's City, and never overrides the actual room or environment in a scene.
 */

export const accessPointKey = (zoneName) => `access_point:${zoneName}`;

export const districtKey = (spaceId) => `district_ref:${spaceId}`;

const clean = (value) => (typeof value === "string" ? value.trim() : "");

/** Every Access Point designation recorded on this place. */
function accessPointEntries(context) {
  return Object.entries(context || {})
    .filter(([key, value]) => key.startsWith("access_point:") && value === "true")
    .map(([key]) => key.slice("access_point:".length));
}

/**
 * The zone that is this place's Access Point, or "" when none is designated.
 * A designation whose zone no longer exists is never reported — the zone list is the
 * authority on which rooms exist.
 */
export function readAccessPoint(context, zones = []) {
  const names = (zones || []).map(z => clean(z?.zone_name)).filter(Boolean);
  return accessPointEntries(context).find(name => names.includes(name)) || "";
}

/**
 * The same map with the Access Point moved to this zone (or cleared when empty).
 * A property has one point of entry, so designating a zone releases any other.
 */
export function writeAccessPoint(context, zoneName) {
  const next = { ...(context || {}) };
  accessPointEntries(context).forEach(name => { delete next[accessPointKey(name)]; });
  const value = clean(zoneName);
  if (value) next[accessPointKey(value)] = "true";
  return next;
}

/** The City/District reference saved for one workspace or living space. */
export function readDistrictReference(context, spaceId) {
  if (!spaceId) return "";
  return clean((context || {})[districtKey(spaceId)]);
}

/** The same map with this space's City/District reference set, changed or removed. */
export function writeDistrictReference(context, spaceId, zoneName) {
  if (!spaceId) return { ...(context || {}) };
  const next = { ...(context || {}) };
  const value = clean(zoneName);
  if (value) next[districtKey(spaceId)] = value;
  else delete next[districtKey(spaceId)];
  return next;
}

/**
 * The World's own City/District references — its existing zones.
 * Empty for an ordinary place: the field is offered only inside a World.
 */
export function worldDistrictOptions(location, isWorld = false) {
  if (!isWorld) return [];
  return [...new Set((location?.zones || []).map(z => clean(z?.zone_name)).filter(Boolean))];
}

/**
 * The area a space sits in, for scene, narrative and image context.
 * Empty when none was chosen — nothing is inferred from the World's name or another space.
 */
export function spaceDistrict(location, spaceId) {
  return readDistrictReference(location?.resident_housing_context, spaceId);
}

/**
 * The context note that names the area around a space.
 * It describes the surrounding area only: it never moves the moment into another room,
 * never replaces the actual zone or environment, and never renames the World.
 */
export function districtContextNote(location, spaceId) {
  const district = spaceDistrict(location, spaceId);
  if (!district) return "";
  return ` The area around this space is ${district}. It places this space inside that part of the World; it never changes the room, zone or environment actually being shown.`;
}

/**
 * The context note that names the property's point of entry.
 * Used for arrival and departure only — it never adds, moves or renames a room.
 */
export function accessPointNote(location) {
  const zone = readAccessPoint(location?.resident_housing_context, location?.zones);
  if (!zone) return "";
  return ` The point of entry for this place is ${zone}: arrivals come in and departures leave through it. It is the same room the property already has.`;
}