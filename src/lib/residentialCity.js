import { base44 } from "@/api/base44Client";
import { isWorldLocation } from "@/lib/worlds";

/**
 * City information, read from the authoritative place records.
 *
 * A regular Location carries one City for the whole property. A World carries a City on
 * each of its workspaces and residential spaces, so a person's city inside a World comes
 * from the space they are actually in — never from the World's name.
 *
 * Two different facts are kept apart:
 *   residenceCity — the city of the place a character lives.
 *   currentCity   — the city of the place a character is physically in right now.
 */

const clean = (value) => (typeof value === "string" ? value.trim() : "");

/** The residential space of a character inside one location record, if any. */
export function residenceSpace(location, characterId) {
  if (!location || !characterId) return null;
  const unit = (location.residential_units || []).find(u => (u.occupant_character_ids || []).includes(characterId));
  if (unit) return unit;
  return (location.environments || []).find(e => (e.occupant_character_ids || []).includes(characterId)) || null;
}

/**
 * The city of a character's established residence.
 * Their own space's city first, then the property's own City. Empty when neither is set —
 * a World's name is never substituted for a space that has no city of its own.
 */
export function residenceCity(location, characterId) {
  if (!location) return "";
  const spaceCity = clean(residenceSpace(location, characterId)?.city);
  if (spaceCity) return spaceCity;
  // A World's own name is never a city, and a World's spaces decide their own cities.
  return isWorldLocation(location) ? "" : clean(location.city);
}

/**
 * The city of the place a character is physically in right now.
 * Inside a World the space they are in decides it: the business they work in, or the
 * residence they stay in. Empty when no city has been established for that space.
 */
export function currentCity(location, characterId) {
  if (!location) return "";
  // A regular place carries one city for everything inside it; a World carries none of
  // its own — only its individual spaces do, so nothing is ever borrowed from the World.
  const propertyCity = isWorldLocation(location) ? "" : clean(location.city);
  if (propertyCity) return propertyCity;
  if (!characterId) return "";
  const workplace = (location.workplaces || []).find(w => (w.worker_character_ids || []).includes(characterId));
  const space = residenceSpace(location, characterId) || workplace;
  return clean(space?.city);
}

/**
 * Write the residential city back to each resident's existing Main Identity City field.
 * A residence with no established city leaves the character's own City untouched.
 */
export async function syncResidentialCity({ location, characterIds = [], characters = [] }) {
  if (!location) return;
  await Promise.all(
    characterIds
      .filter(id => id && !id.startsWith("npc__"))
      .map(id => {
        const city = residenceCity(location, id);
        if (!city) return null;
        const existing = characters.find(c => c.id === id);
        if (existing && clean(existing.city) === city) return null;
        return base44.entities.Character.update(id, { city }).catch(() => {});
      })
      .filter(Boolean)
  );
}