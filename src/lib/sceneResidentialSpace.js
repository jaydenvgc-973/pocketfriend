import { getUnitById } from "@/lib/residentialUnits";
import { getWorkplaceById } from "@/lib/locationWorkspaces";
import { isOnSiteResidenceZone } from "@/lib/onsiteResidence";
import { isJailOrPrison } from "@/lib/jailSceneRules";

/**
 * WHICH SPACES ARE LIVING SPACES.
 *
 * A character's association with a property is not presence inside every space of it. A
 * hotel's employee works in its lobby and its workspaces; a building's worker belongs to
 * its maintenance rooms; a city's NPC belongs to its streets. None of them is inside a
 * guest's room, a resident's apartment or a family's house merely because that residence
 * exists inside the property they are associated with.
 *
 * So the Scenes page asks this question about the SPACE it is in, not only about the
 * property's category: a room, a suite or an apartment is a living space, and a living
 * space is populated by the people who are actually in it.
 *
 * It reads only what Places already stores — the property's category, its residential
 * units, its on-site residences, its workplaces and its zones. It adds no permission, no
 * occupancy record and no new classification, and it moves nobody: it decides nothing
 * except whether the surrounding property's general population may be offered here.
 */

// A room that is a living space by its own name — the room a residence is shown through.
const LIVING_SPACE_ZONE = /(bedroom|guest room|guest suite|suite|apartment|residence|dorm|studio|tent|encampment|sleeping area)/i;

// A facility whose rooms belong to its own operation, never to a household: a cell is a
// cell and a patient room is a patient room. Their own people keep them exactly as before.
const FACILITY_CATEGORIES = new Set(["medical"]);

export function isResidentialSceneSpace(location, { spaceId = null, zoneName = null } = {}) {
  if (!location) return false;
  // Inside a business of the property the scene is that business, whatever the property is.
  if (spaceId && getWorkplaceById(location, spaceId)) return false;
  if (location.category === "home") return true;
  if (isOnSiteResidenceZone(location, zoneName)) return true;
  if (isJailOrPrison(location) || FACILITY_CATEGORIES.has(location.category)) return false;
  // A residential unit of a hotel, building or campus: a room, a suite, an apartment.
  if (spaceId && getUnitById(location, spaceId)) return true;
  return LIVING_SPACE_ZONE.test(String(zoneName || ""));
}