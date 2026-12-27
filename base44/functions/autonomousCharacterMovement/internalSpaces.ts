/**
 * internalSpaces — the establishments and public spaces that exist INSIDE a place.
 *
 * A World, a resort, a campus or a mixed-use property is ONE location record. Its restaurants,
 * bars, shops, gyms, clinics, airport and public spaces live in that record's own
 * `workplaces[]` and `environments[]`, and its residences live in `residential_units[]`.
 * Every one of them shares the parent's location id.
 *
 * Destination selection reads LocationReference records, so the establishments inside a place
 * were never candidates: the only thing a resident or guest could "travel to" was the property
 * itself — which they were already standing in — and the property's own generic category said
 * it held nothing to eat, nothing to do and nobody to see. That is why people living in or
 * visiting a World never went to its restaurant, its bar or its beach.
 *
 * This module makes those existing spaces candidates in their own right, using the identifiers
 * Places already keeps (workplace_id, business_category, business_type, environment id and
 * type) and the app's existing location categories, so the existing scorer and the existing
 * movement authority decide everything. Nothing is created, re-assigned or inferred into an
 * assignment, and a private residence is never a candidate: visiting someone's apartment needs
 * an invitation, not a need.
 */

import { applyHealthArrivalBenefit } from './healthArrivalBenefit.ts';

// The app's own location category vocabulary — the same words the scorer already reads.
const KNOWN_CATEGORIES = new Set([
  'home', 'hotel', 'shelter', 'workplace', 'gym', 'social', 'outdoor', 'food_drink', 'medical',
  'education', 'grocery', 'religion', 'government', 'public', 'business', 'school', 'community',
  'generic', 'jail_prison', 'transportation',
]);

/**
 * What kind of place a business inside a property actually is, in the app's own category
 * vocabulary. An establishment keeps its identity whoever is standing in it: the restaurant an
 * employee works in is still a restaurant to the customer who decides to dine there.
 */
export function workplaceCategory(workplace) {
  if (!workplace) return 'generic';
  const declared = String(workplace.business_category || '').toLowerCase();
  const text = `${workplace.business_type || ''} ${workplace.name || ''}`.toLowerCase();

  // An explicit eating place is a place to eat, whatever its broader category says.
  if (/restaurant|cafe|café|bistro|diner|grill|kitchen|bakery|pizz|taqueria|coffee|juice|deli|eatery|steakhouse|sushi|noodle|creamery/.test(text)) return 'food_drink';
  // Otherwise the declared business category is the establishment's own answer.
  if (declared && KNOWN_CATEGORIES.has(declared)) return declared;

  if (/bar|lounge|pub|club|nightclub|tavern|arcade|karaoke|casino/.test(text)) return 'social';
  if (/gym|fitness|yoga|pilates|pool|swim|tennis|court|recreation|sports/.test(text)) return 'gym';
  if (/clinic|hospital|medical|pharmacy|dental|doctor/.test(text)) return 'medical';
  if (/grocery|market|supermarket|bodega|convenience/.test(text)) return 'grocery';
  if (/store|shop|boutique|retail|mall|outlet|jewel|book|record/.test(text)) return 'business';
  if (/park|beach|garden|trail|pier|promenade|plaza|square/.test(text)) return 'outdoor';
  if (/school|academy|college|university|library/.test(text)) return 'education';
  if (/community|center|centre|hub|hall/.test(text)) return 'community';
  if (/office|agency|firm|corporate/.test(text)) return 'workplace';
  return 'generic';
}

/**
 * Every space inside this place a person may independently go to: the businesses operating in
 * it and its public (community) spaces. Private residences are never included.
 */
export function internalSpaceCandidates(location) {
  if (!location) return [];
  const out = [];

  for (const w of (Array.isArray(location.workplaces) ? location.workplaces : [])) {
    if (!w?.workplace_id) continue;
    const name = String(w.name || '').replace(/\s+/g, ' ').trim();
    if (!name) continue;
    out.push({
      spaceId: `workspace:${w.workplace_id}`,
      spaceName: name,
      name,
      category: workplaceCategory(w),
      description: w.description || '',
      features: Array.isArray(w.features) ? w.features : [],
      subtype: [w.business_type, w.business_category].filter(Boolean),
      workerIds: Array.isArray(w.worker_character_ids) ? w.worker_character_ids : [],
      kind: 'workplace',
    });
  }

  for (const e of (Array.isArray(location.environments) ? location.environments : [])) {
    if (!e?.id || e.type !== 'community') continue;
    const name = String(e.name || '').replace(/\s+/g, ' ').trim();
    if (!name) continue;
    out.push({
      spaceId: `communal:${e.id}`,
      spaceName: name,
      name,
      category: 'outdoor',
      description: '',
      features: [],
      subtype: ['community_space'],
      workerIds: [],
      kind: 'communal',
    });
  }

  return out;
}

/**
 * The space as a place the existing scorer can read. It deliberately carries no workplaces and
 * no environments of its own, so scoring it can never recurse into the place that holds it.
 */
function spaceAsPlace(space, parent) {
  return {
    id: parent.id,
    name: space.name,
    category: space.category,
    subtype: space.subtype,
    venue_types: [],
    features: space.features,
    description: space.description,
    location_type: 'global',
    parent_location_type: '',
    workplaces: [],
    environments: [],
  };
}

/**
 * The best space inside this place for this person right now, scored by the SAME established
 * scorer every other destination uses — so personality, quirks, affordability, nightlife rules,
 * obligations and the existing decision weights all apply unchanged.
 *
 * Returns null when nothing inside the place answers anything, which is exactly the existing
 * "no movement just to move" rule: a space is a candidate only when it scores.
 */
export function bestInternalSpace(location, char, vals, nowET, scoreFn) {
  if (!location || typeof scoreFn !== 'function') return null;
  let best = null;
  for (const space of internalSpaceCandidates(location)) {
    const score = scoreFn(spaceAsPlace(space, location), char, vals, nowET);
    if (!(score > 0)) continue;
    if (!best || score > best.score) best = { ...space, score };
  }
  return best;
}

/**
 * Where the person actually is, as a place: standing in the World's restaurant is not standing
 * in the World's own generic category. Used to read what their current surroundings can give
 * them — never to decide eligibility, which stays with the record itself.
 */
export function effectivePlaceView(location, char) {
  if (!location) return location;
  const spaceId = char?.presence_space_id;
  if (!spaceId || char.presence_space_location_id !== location.id) return location;
  const space = internalSpaceCandidates(location).find((s) => s.spaceId === spaceId);
  if (!space) return location;
  return { ...location, category: space.category, name: space.name, subtype: space.subtype, features: space.features };
}

// What a person is doing in each kind of space. The two care activities keep the app's
// established activity names, so their existing benefit guards recognise them.
const SPACE_ACTIVITY = {
  food_drink: 'eating a meal',
  social: 'out with company',
  gym: 'working out at the gym',
  medical: 'attending a medical appointment',
  grocery: 'shopping for groceries',
  business: 'shopping',
  outdoor: 'spending time outside',
  community: 'spending time in the community',
  education: 'studying',
  workplace: 'working',
};

/**
 * The arrival itself, at a space inside a place.
 *
 * A trip made for Health is the activity, so arriving where that care happens pays the
 * established amount now — exactly as it does at a standalone clinic or gym. Whether this is
 * the person's own workplace is decided by the establishment they entered, never by the
 * property id it shares with their home.
 */
export async function applyInternalArrival(base44, char, place, space, topNeed) {
  if (!char || !place || !space) return null;
  const result = { activity: null, health: null };

  const activity = SPACE_ACTIVITY[space.category] || null;
  if (activity) {
    await base44.asServiceRole.entities.Character.update(char.id, { current_activity: activity }).catch(() => {});
    result.activity = activity;
  }

  result.health = await applyHealthArrivalBenefit(
    base44,
    char,
    { id: place.id, name: space.spaceName || place.name, category: space.category },
    topNeed,
    { worksAtDestination: (space.workerIds || []).includes(char.id) },
  );

  return result;
}