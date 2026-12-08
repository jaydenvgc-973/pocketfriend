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
 * Every zone of this place that is an Entry Point, in the place's own zone order.
 * A designation whose zone no longer exists is never reported — the zone list is the
 * authority on which rooms exist.
 */
export function readAccessPoints(context, zones = []) {
  const names = (zones || []).map(z => clean(z?.zone_name)).filter(Boolean);
  const designated = accessPointEntries(context);
  return names.filter(name => designated.includes(name));
}

/** The place's first Entry Point, or "" when none is designated. */
export function readAccessPoint(context, zones = []) {
  return readAccessPoints(context, zones)[0] || "";
}

/**
 * Designate or release ONE zone of this place. Another zone keeps its own designation:
 * a place may have several Entry Points, or none, and the user decides how many.
 */
export function toggleAccessPoint(context, zoneName, isEntryPoint) {
  const next = { ...(context || {}) };
  const value = clean(zoneName);
  if (!value) return next;
  if (isEntryPoint) next[accessPointKey(value)] = "true";
  else delete next[accessPointKey(value)];
  return next;
}

/**
 * The same map with every zone released and this one designated.
 * Kept for callers that deliberately replace the whole designation.
 */
export function writeAccessPoint(context, zoneName) {
  const next = { ...(context || {}) };
  accessPointEntries(context).forEach(name => { delete next[accessPointKey(name)]; });
  const value = clean(zoneName);
  if (value) next[accessPointKey(value)] = "true";
  return next;
}

/**
 * ENTRY POINTS OF A CONFIGURED SPACE — a workspace, a living space, a communal / public
 * space. The same map, the same rule, one key per space:
 *
 *   space_entry:<spaceId>   "true"   this configured space is an Entry Point
 *
 * A space being an Entry Point says only that people come in and go out through it. It
 * never changes what the space is, and it is independent of Indoor/Outdoor, Part of Main
 * Category, City/District references and the space's own rooms.
 */
export const spaceEntryKey = (spaceId) => `space_entry:${spaceId}`;

/** Every configured space of this place designated as an Entry Point. */
export function readSpaceEntryPoints(context) {
  return Object.entries(context || {})
    .filter(([key, value]) => key.startsWith("space_entry:") && value === "true")
    .map(([key]) => key.slice("space_entry:".length));
}

/** Whether this configured space is an Entry Point. */
export function isSpaceEntryPoint(context, spaceId) {
  if (!spaceId) return false;
  return clean((context || {})[spaceEntryKey(spaceId)]) === "true";
}

/** The same map with this space designated as an Entry Point, or released. */
export function toggleSpaceEntryPoint(context, spaceId, isEntryPoint) {
  const next = { ...(context || {}) };
  if (!spaceId) return next;
  if (isEntryPoint) next[spaceEntryKey(spaceId)] = "true";
  else delete next[spaceEntryKey(spaceId)];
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
  const context = location?.resident_housing_context;
  const zones = readAccessPoints(context, location?.zones);
  const spaceIds = readSpaceEntryPoints(context);
  if (zones.length === 0 && spaceIds.length === 0) return "";
  const parts = [];
  if (zones.length > 0) parts.push(`the room${zones.length === 1 ? "" : "s"} ${zones.join(", ")}`);
  if (spaceIds.length > 0) {
    const labels = spaceIds
      .map(id => (location?.workplaces || []).find(w => w.workplace_id === id)?.name
        || (location?.residential_units || []).find(u => u.unit_id === id)?.unit_name
        || (location?.environments || []).find(e => e.id === id)?.name
        || "")
      .filter(Boolean);
    if (labels.length > 0) parts.push(`the space${labels.length === 1 ? "" : "s"} ${labels.join(", ")}`);
  }
  if (parts.length === 0) return "";
  return ` The point${parts.length === 1 ? "" : "s"} of entry for this place ${parts.length === 1 ? "is" : "are"} ${parts.join(" and ")}: arrivals come in and departures leave through them. They are the same spaces the place already has.`;
}