/**
 * NEXT SCENE DESTINATIONS — a property and the spaces already inside it.
 *
 * The destination list is not a list of properties only: a property may already contain
 * businesses (a residence with workspaces) or a designated living space (a business with
 * an on-site residence). Both are existing records on the location itself, read here so
 * they can be chosen directly instead of hunting through the parent's zones.
 *
 * Nothing here creates, reclassifies, or reassigns anything:
 * - a workspace comes from the property's own `workplaces` (Places),
 * - a residence comes from a residential `environments` entry the user configured,
 * - a parent keeps its category, hours, staff and residents.
 *
 * Each child resolves to the SAME parent location record plus its own space:
 * a workspace travels through the existing workspace unit pathway, a residence through
 * its existing zone and environment.
 */
import {
  getLocationWorkplaces,
  getWorkplaceZoneName,
  toWorkspaceSpaceId,
} from '@/lib/locationWorkspaces';
import { getOnSiteResidence, getOnSiteResidenceZones } from '@/lib/onsiteResidence';
import { getResidentialUnits } from '@/lib/residentialUnits';
import { communalSpaces, getCommunalSpaceZoneName } from '@/lib/communalSpaces';
import { isSpaceEntryPoint, readAccessPoints } from '@/lib/spaceDesignations';

const normalize = (name) => String(name || '').trim().toLowerCase();

/** The parent's own zones among the given names, in the property's order. */
function zonesAmong(location, names) {
  const wanted = new Set((names || []).map(normalize));
  return (location?.zones || [])
    .map((z) => z?.zone_name)
    .filter((n) => n && wanted.has(normalize(n)));
}

function workspaceChild(location, workplace) {
  const zoneName = getWorkplaceZoneName(location, workplace) || '';
  const zoneNames = zonesAmong(location, workplace.zone_names);
  return {
    key: toWorkspaceSpaceId(workplace.workplace_id),
    name: workplace.name,
    kind: 'workspace',
    kindLabel: 'Business',
    locationId: location.id,
    unitId: toWorkspaceSpaceId(workplace.workplace_id),
    zoneName,
    zoneNames: zoneNames.length > 0 ? zoneNames : (zoneName ? [zoneName] : []),
    environmentId: '',
    isEntryPoint: isSpaceEntryPoint(location?.resident_housing_context, workplace.workplace_id),
  };
}

/** One living space of the property — its own household, rooms and pictures. */
function livingSpaceChild(location, unit, nounLabel) {
  const zoneNames = zonesAmong(location, unit.zone_names?.length ? unit.zone_names : [unit.zone_name]);
  const primary = zoneNames.find((n) => {
    const zone = (location.zones || []).find((z) => normalize(z.zone_name) === normalize(n));
    return (zone?.image_urls || []).length > 0;
  }) || zoneNames[0] || '';
  return {
    key: `living:${unit.unit_id}`,
    name: unit.unit_name,
    kind: 'living',
    kindLabel: nounLabel,
    locationId: location.id,
    unitId: unit.unit_id,
    zoneName: primary,
    zoneNames,
    environmentId: '',
    isEntryPoint: isSpaceEntryPoint(location?.resident_housing_context, unit.unit_id),
  };
}

/** One Communal / Public Space of the property — a park, plaza, courtyard, beach. */
function communalSpaceChild(location, space) {
  const zoneNames = zonesAmong(location, space.zone_names);
  return {
    key: `communal:${space.space_id}`,
    name: space.name,
    kind: 'communal',
    kindLabel: 'Public space',
    locationId: location.id,
    unitId: space.spaceId,
    zoneName: getCommunalSpaceZoneName(location, space),
    zoneNames,
    environmentId: space.space_id,
    isEntryPoint: !!space.is_entry_point,
  };
}

function residenceChild(location) {
  const residence = getOnSiteResidence(location);
  if (!residence) return null;
  const zones = getOnSiteResidenceZones(location);
  const primary = zones.find((z) => (z.image_urls || []).length > 0) || zones[0] || null;
  return {
    key: `residence:${residence.id}`,
    name: residence.name || 'On-Site Residence',
    kind: 'residence',
    kindLabel: 'Residence',
    locationId: location.id,
    unitId: '',
    zoneName: primary?.zone_name || '',
    zoneNames: zones.map((z) => z.zone_name).filter(Boolean),
    environmentId: residence.id,
    isEntryPoint: isSpaceEntryPoint(location?.resident_housing_context, residence.id),
  };
}

/** The word this property uses for one of its living spaces (apartment, room, cell …). */
function livingSpaceLabel(location) {
  const category = location?.category;
  if (category === 'hotel') return 'Room';
  if (category === 'medical') return 'Patient room';
  if (category === 'jail_prison' || location?.is_confinement_facility) return 'Cell';
  if (category === 'school') return 'Dorm room';
  return 'Living space';
}

/**
 * Every property with the spaces already established inside it: its businesses, its living
 * spaces, its Communal / Public Spaces, and its on-site residence. Each is one entry under
 * its own property — a bedroom, a bathroom or a stockroom is never listed as a destination
 * of its own, because it is a room of a space, not a space.
 */
export function buildNextSceneDestinations(locations = []) {
  return (locations || [])
    .filter((l) => l?.id && l?.name)
    .map((location) => {
      const label = livingSpaceLabel(location);
      return {
        location,
        children: [
          ...getLocationWorkplaces(location).map((w) => workspaceChild(location, w)),
          ...getResidentialUnits(location).map((u) => livingSpaceChild(location, u, label)),
          ...communalSpaces(location).map((s) => communalSpaceChild(location, s)),
          residenceChild(location),
        ].filter(Boolean),
      };
    });
}

/**
 * The property's own rooms — the ones that do not belong to one of its configured spaces.
 * A room assigned to a business, a living space or a Communal / Public Space stays with
 * that space, so choosing the property never lists another space's rooms as its own.
 */
export function parentOwnZoneNames(location, children = []) {
  const claimed = new Set();
  (children || []).forEach((c) => (c.zoneNames || []).forEach((n) => claimed.add(normalize(n))));
  // The on-site residence and every environment's rooms belong to that environment.
  (location?.environments || []).forEach((env) => {
    (env.zone_names || []).forEach((n) => claimed.add(normalize(n)));
  });
  return (location?.zones || [])
    .map((z) => z?.zone_name)
    .filter((n) => n && !claimed.has(normalize(n)));
}

/** The rooms of this property that are themselves Entry Points. */
export function parentEntryPointZones(location) {
  return readAccessPoints(location?.resident_housing_context, location?.zones);
}

/**
 * Search the property names and the spaces inside them. A property that matches keeps all
 * its spaces; a space that matches keeps its property as the heading it belongs to.
 */
export function filterNextSceneDestinations(sections = [], query = '') {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return sections;
  return sections
    .map(({ location, children }) => {
      if (normalize(location.name).includes(q)) return { location, children };
      const matching = children.filter((c) => normalize(c.name).includes(q));
      return matching.length > 0 ? { location, children: matching } : null;
    })
    .filter(Boolean);
}