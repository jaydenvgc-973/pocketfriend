/**
 * THE CO-WORKER STANDARD — ONE RULE. EVERY LOCATION. EVERY ACCOUNT. EVERY CHARACTER.
 *
 * This is not a per-character rule and not a per-location rule. It is the single definition
 * of "where someone works", and every co-worker identification in the app reads it.
 *
 * It is the same authority the app already applies to employment (src/lib/employmentAuthority.js):
 * a property that keeps its employment in its own businesses is a BUILDING, never an employer.
 * Its property-level worker roster is the UNION of those businesses — a derived convenience,
 * never an authority of its own, and never a place two people "share" because they appear in it.
 *
 * Therefore an establishment is exactly one of:
 *
 *   1. A business inside a property — `workplaces[]` — with its own roster. Two people are
 *      co-workers only when the SAME business claims them. A World containing many workspaces
 *      is many establishments, never one shared workspace.
 *
 *   2. A location that has no workplaces — a standalone business, gym, school, church, clinic.
 *      Its own worker roster is its establishment.
 *
 * A property's own `worker_character_ids` is never an establishment and never membership
 * evidence while that property has workplaces. Someone listed only on that union, with no
 * business claiming them, has no establishment there — the union is not an assignment.
 *
 * Nothing here writes employment. It only decides who genuinely shares a workplace.
 */

/** A location's configured businesses, in the order Places lists them. */
export const workplacesOf = (location) =>
  (Array.isArray(location?.workplaces) ? location.workplaces : []).filter((w) => w?.workplace_id || w?.name);

/** True when this location keeps its employment inside its businesses. */
export const hasWorkplaces = (location) => workplacesOf(location).length > 0;

/** Stable identity of one business inside one property. */
export const workplaceKey = (locationId, workplace) =>
  `wp:${locationId}:${workplace?.workplace_id || workplace?.name}`;

/** Stable identity of a location that employs in its own right (no workplaces inside it). */
export const locationKey = (locationId) => `loc:${locationId}`;

/**
 * Every establishment the records actually define, with the people each one claims on its
 * own roster. The property-level union is deliberately absent.
 */
export function buildEstablishments(locations) {
  const establishments = new Map();

  const add = (key, info) => {
    if (!establishments.has(key)) establishments.set(key, { key, members: new Set(), ...info });
    return establishments.get(key);
  };

  for (const location of locations) {
    const workplaces = workplacesOf(location);

    if (workplaces.length > 0) {
      for (const workplace of workplaces) {
        const entry = add(workplaceKey(location.id, workplace), {
          kind: 'workplace',
          locationId: location.id,
          locationName: location.name || null,
          workplaceId: workplace.workplace_id || null,
          workplaceName: workplace.name || null,
        });
        for (const id of (workplace.worker_character_ids || [])) if (id) entry.members.add(id);
      }
      // A property that keeps employment in its businesses never becomes an establishment.
      continue;
    }

    const entry = add(locationKey(location.id), {
      kind: 'location',
      locationId: location.id,
      locationName: location.name || null,
      workplaceId: null,
      workplaceName: null,
    });
    for (const id of (location.worker_character_ids || [])) if (id) entry.members.add(id);
  }

  return establishments;
}

/**
 * The establishments one person actually works in, from both directions the app records
 * employment: their own employment links (primary and every additional one, including the
 * business name each link stores), and any roster that names them.
 */
export function employmentKeysOf(character, { establishments, locationById, locationByName, norm }) {
  const keys = new Set();

  const links = [];
  if (character.occupation_location_id || character.occupation_location_name) {
    links.push({
      location_id: character.occupation_location_id || null,
      location_name: character.occupation_location_name || null,
      workplace_name: character.work_details?.workplace_name || null,
    });
  }
  for (const additional of (Array.isArray(character.additional_occupation_locations) ? character.additional_occupation_locations : [])) {
    if (additional?.location_id || additional?.location_name) {
      links.push({
        location_id: additional.location_id || null,
        location_name: additional.location_name || null,
        workplace_name: additional.workplace_name || null,
      });
    }
  }

  for (const link of links) {
    const location = (link.location_id ? locationById.get(link.location_id) : null)
      || (link.location_name ? locationByName.get(norm(link.location_name)) : null)
      || null;
    if (!location) continue;

    const workplaces = workplacesOf(location);

    // A standalone employer: the location itself employs them.
    if (workplaces.length === 0) {
      keys.add(locationKey(location.id));
      continue;
    }

    // A property is not an employer: one of its businesses must claim them. The claim is
    // their presence on that business's roster, or the business their own link names.
    const claimed = workplaces.find((w) => (w.worker_character_ids || []).includes(character.id))
      || workplaces.find((w) => norm(w.name) === norm(link.location_name))
      || workplaces.find((w) => norm(w.name) === norm(link.workplace_name))
      || null;

    if (claimed) keys.add(workplaceKey(location.id, claimed));
  }

  // A roster that names this person is an assignment in its own right.
  for (const [key, establishment] of establishments) {
    if (establishment.members.has(character.id)) keys.add(key);
  }

  return keys;
}