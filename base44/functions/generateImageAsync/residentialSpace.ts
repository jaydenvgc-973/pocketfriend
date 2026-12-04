/**
 * residentialSpace — the specific space a character occupies inside a property.
 *
 * A property such as a city or an apartment building keeps its own zones, but the person
 * living there lives in ONE residence inside it (7868 Bahía Pl, Apartment A3, a dorm room).
 * The residence already lists its own spaces and, where the user supplied them, its own
 * photographs. Depicting "the city" or "the building" instead of the residence the person
 * is actually standing in is not the moment being photographed.
 *
 * Read-only: it selects from records the caller already loaded. It never writes, never
 * creates a location, and never invents a room.
 */

const norm = (value) => String(value || '').trim().toLowerCase();

// Words that describe no particular room, so they never pick one on their own: "home"
// must not turn "asleep in the bedroom of her home" into the in-home office.
const GENERIC_SPACE_WORDS = new Set(['home', 'house', 'room', 'rooms', 'area', 'space', 'interior', 'exterior']);

function words(value) {
  return norm(value)
    .split(/[^a-z0-9]+/)
    .filter(w => w.length >= 4 && !GENERIC_SPACE_WORDS.has(w));
}

/**
 * Resolve the residence a character occupies and the space (zone) within it.
 *
 * @param {object} locRecord - the resolved LocationReference (may be a parent property)
 * @param {string} characterId - the subject character
 * @param {string} promptLower - the scene prompt, already lowercased
 * @param {string|null} preferredZone - UI/narrative-selected zone, if any
 * @returns {{images: string[], zoneName: string|null, spaceLabel: string}|null}
 *          null when this character has no residence inside this location — the caller then
 *          keeps its existing location-level resolution untouched.
 */
/**
 * Resolve the BUSINESS a character is working at inside a property.
 *
 * While at work the character is not "the building": they are inside one business inside it
 * (Agency (NJ), not Gateway House). That business already lists its own rooms, and the
 * property keeps the reference photographs for those same room names. Depicting the property's
 * bedroom instead of the business the person is working in is not the moment being photographed.
 *
 * @returns {{images: string[], zoneName: string|null, spaceLabel: string}|null}
 *          null when this character is not at work here — the caller keeps its own resolution.
 */
export function resolveWorkplaceSpaceRefs(locRecord, characterId, presenceStatus, preferredZone) {
  if (!locRecord || !characterId || presenceStatus !== 'at_work') return null;

  const workplace = (locRecord.workplaces || []).find(w =>
    (w.worker_character_ids || []).includes(characterId)
  );
  if (!workplace) return null;

  const zoneNames = (workplace.zone_names || []).filter(Boolean);
  const pref = norm(preferredZone);
  const zoneName = pref
    ? zoneNames.find(z => norm(z) === pref) ||
      zoneNames.find(z => norm(z).includes(pref) || pref.includes(norm(z))) ||
      null
    : null;

  const propertyZone = zoneName
    ? (locRecord.zones || []).find(z => norm(z.zone_name) === norm(zoneName))
    : null;
  const ownImages = (workplace.zone_images || []).map(z => z?.url).filter(Boolean);
  const images = [...ownImages, ...((propertyZone?.image_urls) || [])].slice(0, 4);

  return { images, zoneName, spaceLabel: workplace.name || null };
}

export function resolveResidentialSpaceRefs(locRecord, characterId, promptLower, preferredZone) {
  if (!locRecord || !characterId) return null;

  const units = Array.isArray(locRecord.residential_units) ? locRecord.residential_units : [];
  const envs = Array.isArray(locRecord.environments) ? locRecord.environments : [];

  const unit = units.find(u => (u.occupant_character_ids || []).includes(characterId)) || null;
  const env = unit
    ? null
    : envs.find(e => e && e.type === 'residential' && (e.occupant_character_ids || []).includes(characterId)) || null;
  const space = unit || env;
  if (!space) return null;

  const zoneNames = (space.zone_names || []).filter(Boolean);
  const spaceLabel = space.unit_name || space.name || null;
  if (!zoneNames.length) return spaceLabel ? { images: [], zoneName: null, spaceLabel } : null;

  const prompt = String(promptLower || '');

  // 1. The requested space, when the residence actually contains it. A zone named for a
  //    different residence is not used: two apartments can both have a "Bedroom 1".
  const pref = norm(preferredZone);
  let zoneName = pref
    ? zoneNames.find(z => norm(z) === pref) ||
      zoneNames.find(z => norm(z).includes(pref) || pref.includes(norm(z))) ||
      null
    : null;

  // 2. The space the scene itself names, longest name first so "Bedroom 2" beats "Bedroom".
  if (!zoneName) {
    const sorted = [...zoneNames].sort((a, b) => b.length - a.length);
    zoneName = sorted.find(z => prompt.includes(norm(z))) || null;
  }

  // 3. A space named in ordinary words ("asleep in the bedroom") matched against this
  //    residence's own room names only — never another residence's room.
  if (!zoneName) {
    const candidates = zoneNames.filter(z => words(z).some(w => prompt.includes(w)));
    candidates.sort((a, b) => b.length - a.length);
    zoneName = candidates[0] || null;
  }

  // The residence's own photographs first (the user's own space), then the property's
  // photographs for that same room name — the same room, kept by the property.
  const ownImages = (space.zone_images || [])
    .filter(zi => zi && zi.url && (!zoneName || norm(zi.zone_name) === norm(zoneName)))
    .map(zi => zi.url);
  const propertyZone = zoneName
    ? (locRecord.zones || []).find(z => norm(z.zone_name) === norm(zoneName))
    : null;
  const propertyImages = propertyZone ? (propertyZone.image_urls || []) : [];

  const images = (ownImages.length ? ownImages : propertyImages).slice(0, 4);

  if (!images.length && !zoneName) return null;
  return { images, zoneName, spaceLabel };
}