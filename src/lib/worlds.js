/**
 * worlds.js
 *
 * A World is an expansive environment — a city, a district, a campus — built from the
 * location editor's existing category and zone functionality. It is the same
 * LocationReference record as any other place; the only difference is the `world` venue
 * type recorded on it, so no new system, record type or editor is introduced.
 *
 * The designation is read from the record itself, never from the account currently
 * viewing it: a shared World stays a World for every account that can reach it.
 */

export const WORLD_VENUE_TYPE = "world";

/** True when this location carries the World designation. */
export function isWorldLocation(location) {
  if (!location) return false;
  return (location.venue_types || []).includes(WORLD_VENUE_TYPE);
}

/** Every World in the given list, alphabetically by name. */
export function sortWorldsByName(locations = []) {
  return (locations || [])
    .filter(isWorldLocation)
    .sort((a, b) => String(a?.name || "").localeCompare(String(b?.name || ""), undefined, { sensitivity: "base" }));
}

/** Every ordinary location — everything that is not a World. */
export function withoutWorlds(locations = []) {
  return (locations || []).filter((location) => !isWorldLocation(location));
}

/**
 * The World's own cover image — separate from the images belonging to its zones.
 * It is only ever the picture the admin assigned as the cover; an existing zone image
 * is never promoted to it.
 */
export function worldCoverImage(location) {
  return location?.images?.[0] || null;
}