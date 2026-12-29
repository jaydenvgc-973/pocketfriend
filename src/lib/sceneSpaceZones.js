import { useEffect } from "react";
import { getUnitById, getUnitZoneName } from "@/lib/residentialUnits";
import { getWorkplaceById } from "@/lib/locationWorkspaces";
import { getCommunalSpace } from "@/lib/communalSpaces";

/**
 * WHICH OF THE PROPERTY'S ROOMS BELONG TO THE SPACE ON SCREEN.
 *
 * A property is not one room, and the rooms of one internal space are not the rooms of
 * another. These two functions read the assignments Places already stores — a residence's or
 * living space's own zone_names (its primary zone_name when it has no list), a business's own
 * zone_names, a communal space's own zone_names, and the established room a patient room or
 * a cell is shown through — and never invent an association.
 */

/**
 * The zones offered for the space chosen in the space dropdown beneath the picture.
 *
 * Names are matched exactly, so a shared zone stays available for every space it was
 * assigned to and a similar-sounding name is never borrowed. The whole facility keeps every
 * zone of the property. A space that carries no zone assignment of its own — a hospital room,
 * a cell, an apartment whose rooms were never assigned — keeps exactly the list it has today,
 * so no existing option is removed.
 */
export function zonesForSpace(location, zones, spaceId) {
  if (!location || !spaceId) return zones;
  // A Communal / Public Space keeps only the rooms assigned to itself. A park's trail and
  // lawn are not a hotel's lobby, restaurant or fitness center, even when both sit inside
  // the same World. When the occupied space has no rooms configured the dropdown stays
  // empty — it never borrows the rest of the property as a fallback.
  const communal = getCommunalSpace(location, spaceId);
  if (communal) {
    const ownedCommunal = new Set((communal.zone_names || []).filter(Boolean));
    return zones.filter((z) => z?.zone_name && ownedCommunal.has(z.zone_name));
  }
  const workspace = getWorkplaceById(location, spaceId);
  let assigned = workspace ? workspace.zone_names || [] : null;
  if (!workspace) {
    const unit = getUnitById(location, spaceId);
    if (!unit) return zones;
    // Its own rooms, plus the established room this kind of space is shown through
    // (a Patient Room, a Cell, a dorm room) — the same zone the page already selects.
    assigned = [...(unit.zone_names || []), unit.zone_name, getUnitZoneName(location, spaceId)];
  }
  const owned = new Set((assigned || []).filter(Boolean));
  if (owned.size === 0) return zones;
  return zones.filter((z) => z?.zone_name && owned.has(z.zone_name));
}

/**
 * THE SPACE DECIDES WHICH ROOM APPLIES.
 *
 * The selected internal space keeps the room it is associated with. A zone that belongs to a
 * different space of the same property is never left active simply because both sit under
 * that property: choosing a hospital's Room 100 makes its Patient Room the room on screen,
 * while a room of that same space that the user picks stays exactly as they picked it.
 *
 * Returns the zone to use. A whole property (no space chosen) and a space with no room
 * assignments of its own keep the zone they already had.
 */
export function resolveZoneForSpace(location, zones, spaceId, requestedZone) {
  if (!location || !spaceId) return requestedZone;
  const list = zonesForSpace(location, zones || [], spaceId);
  if (!list || list.length === 0) return requestedZone;
  if (requestedZone && list.some((z) => z.zone_name === requestedZone)) return requestedZone;
  // The space's own established room first (a patient room, a cell, a communal space's
  // room), then its first assigned room.
  const own = getUnitZoneName(location, spaceId);
  if (own && list.some((z) => z.zone_name === own)) return own;
  return list[0].zone_name || requestedZone;
}

/**
 * Keeps the room on screen belonging to the space on screen — when the page opens inside a
 * space (an arrival carrying a room, a return to the page) as well as when the user chooses
 * one. It only ever corrects a zone the space does not own, so a room the user picks inside
 * that space is never taken from them.
 */
export function useSceneSpaceZone({ location, spaceId, activeZone, setActiveZone }) {
  useEffect(() => {
    if (!location?.id || !spaceId) return;
    const next = resolveZoneForSpace(location, location.zones || [], spaceId, activeZone);
    if (next && next !== activeZone) setActiveZone(next);
  }, [location?.id, spaceId]);
}