/**
 * communalSpaces — Communal / Public Spaces inside a property or World.
 *
 * A park, a beach, a public plaza, a communal courtyard, a playground: a place inside a
 * property that is neither a business nor a residence, but is still its own space with its
 * own rooms, pictures, City and Entry Points.
 *
 * It uses the architecture the property already has: an environment of type `community`
 * (Places > Environments). Nothing new is stored, and no location or zone is converted.
 *
 * Two things an environment does not already carry are kept in the same per-space map the
 * place uses for its district references and entry points, so they belong to that one space
 * and to nothing else:
 *
 *   communal_desc:<environmentId>   the space's own description
 *   space_entry:<environmentId>     "true" when this space is an Entry Point
 */
import { isSpaceEntryPoint, readSpaceEntryPoints } from '@/lib/spaceDesignations';

export const COMMUNAL_SPACE_PREFIX = 'communal:';

export const toCommunalSpaceId = (environmentId) => `${COMMUNAL_SPACE_PREFIX}${environmentId}`;

export const isCommunalSpaceId = (spaceId) =>
  typeof spaceId === 'string' && spaceId.startsWith(COMMUNAL_SPACE_PREFIX);

const clean = (value) => (typeof value === 'string' ? value.trim() : '');

export const communalDescriptionKey = (environmentId) => `communal_desc:${environmentId}`;

/** Every environment of this place that is a Communal / Public Space, in the user's order. */
export function communalEnvironments(location) {
  return (location?.environments || []).filter((env) => env?.id && env?.name && env.type === 'community');
}

/** The space's own description, or "" when the user has not written one. */
export function communalDescription(location, environmentId) {
  return clean((location?.resident_housing_context || {})[communalDescriptionKey(environmentId)]);
}

/**
 * The place's Communal / Public Spaces, shaped like the other configured spaces so the
 * destination list, Travel and Scenes can treat them the same way.
 */
export function communalSpaces(location) {
  return communalEnvironments(location).map((env) => ({
    space_id: env.id,
    spaceId: toCommunalSpaceId(env.id),
    environment_id: env.id,
    name: env.name,
    kind: 'communal',
    description: communalDescription(location, env.id),
    zone_names: Array.isArray(env.zone_names) ? env.zone_names.filter(Boolean) : [],
    zone_images: Array.isArray(env.zone_images) ? env.zone_images : [],
    physical_setting: env.physical_setting || '',
    city: env.city || '',
    follows_business_hours: env.follows_business_hours !== false,
    is_entry_point: isSpaceEntryPoint(location?.resident_housing_context, env.id),
  }));
}

/** One Communal / Public Space by its id, or null. */
export function getCommunalSpace(location, environmentId) {
  if (!environmentId) return null;
  const id = isCommunalSpaceId(environmentId)
    ? environmentId.slice(COMMUNAL_SPACE_PREFIX.length)
    : environmentId;
  return communalSpaces(location).find((s) => s.space_id === id) || null;
}

/** The space a visit's `unitId` points at, or null (units, workplaces and others included). */
export function getCommunalSpaceBySpaceId(location, spaceId) {
  if (!isCommunalSpaceId(spaceId)) return null;
  return getCommunalSpace(location, spaceId);
}

/** The zone that shows this space: its first room with pictures, else its first room. */
export function getCommunalSpaceZoneName(location, space) {
  if (!location || !space) return '';
  const assigned = new Set(space.zone_names || []);
  const zones = (location.zones || []).filter((z) => z?.zone_name && assigned.has(z.zone_name));
  const withImages = zones.find((z) => (z.image_urls || []).length > 0);
  return (withImages || zones[0])?.zone_name || space.zone_names[0] || '';
}

/**
 * WHO IS PHYSICALLY IN THIS COMMUNAL / PUBLIC SPACE RIGHT NOW.
 *
 * A communal space carries no occupancy record of its own, and it never needs one: the
 * presence record written by an actual movement names the space the person is standing in.
 * Anyone whose own presence names this space is here — no employment, residence, invitation
 * or companion is required. Nobody is inferred from being at the property.
 */
export function getCommunalSpacePresentIds(location, spaceId, characters = []) {
  if (!location?.id || !spaceId) return [];
  const id = String(spaceId);
  return (characters || [])
    .filter((c) => c?.id
      && c.presence_space_id === id
      && c.presence_space_location_id === location.id
      && !['deceased', 'deleted', 'merged'].includes(c.life_status)
      && !['deceased', 'deleted', 'merged'].includes(c.status))
    .map((c) => c.id);
}

/** The configured spaces of this place designated as Entry Points. */
export function spaceEntryPointIds(location) {
  return readSpaceEntryPoints(location?.resident_housing_context);
}