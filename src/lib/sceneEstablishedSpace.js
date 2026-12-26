/**
 * sceneEstablishedSpace — WHERE THE PEOPLE ALREADY IN A PLACE ACTUALLY ARE.
 *
 * Opening a place to WATCH the people in it is not an arrival: nobody walks in, and the
 * property's point of entry is not where they are. This resolves the space a watched scene
 * opens in from what those people's own records already establish, using only existing
 * data — never a new location system and never a move:
 *
 *   1. the space a person's record says they physically occupy (presence_space_name,
 *      written only by an actual movement), when it names a zone this place really has;
 *   2. what they are actually doing (current_activity / a sleeping presence), resolved to
 *      one of this place's OWN rooms through the existing activity resolver — inside the
 *      chosen apartment or workplace first, then a shared facility of the property.
 *
 * Nothing here decides presence, relocates anyone, or invents a room: an occupant whose
 * circumstances name no room keeps the property-level behaviour exactly as it was, and the
 * point of entry keeps its own arrival and departure meaning.
 */
import { getOccupiedSpace, getSharedZoneNames, matchZone } from '@/lib/sceneActivityZoneResolver';

const norm = (value) => String(value ?? '').trim().toLowerCase();

/**
 * The room kinds an established activity happens in, as search terms only. A kind is
 * resolved to a room this place actually has — it never names one itself, so a house
 * without a study simply has no study to resolve.
 */
const ACTIVITY_SPACES = [
  { test: /\b(shower|showering|bath|bathing|brushing (my |their |his |her )?teeth|shaving|skincare|wash(ing)? (my |their |his |her )?face|getting cleaned up|bathroom)\b/i, hints: ['shower', 'bath', 'bathroom'] },
  { test: /\b(sleep|sleeping|asleep|nap|napping|in bed|bedroom|lying down|woke up|waking up|just woke|getting dressed|getting undressed|undressing)\b/i, hints: ['bedroom', 'bed room'] },
  { test: /\b(cook|cooking|baking|breakfast|lunch|dinner|making (tea|coffee|a meal|something to eat)|putting the kettle|kettle|kitchen|preparing (a )?meal|meal prep|doing the dishes|washing dishes|snack|fixing (a |himself |herself )?(drink|meal))\b/i, hints: ['kitchen', 'galley'] },
  { test: /\b(watching (tv|television|a show|a movie|something)|on the (sofa|couch)|living room|lounge|relaxing|unwinding|in front of the tv|sitting on the couch)\b/i, hints: ['living room', 'living', 'lounge'] },
  { test: /\b(studying|at (my |their |his |her )?desk|home office|office|paperwork|on the laptop|on the computer|working on (a |the )?(report|paper|project))\b/i, hints: ['study', 'office', 'desk'] },
  { test: /\b(eating|having (breakfast|lunch|dinner)|at the table|dining)\b/i, hints: ['dining area', 'dining', 'breakfast'] },
  { test: /\b(garage|working on the car|car repair|tools in the garage)\b/i, hints: ['garage', 'carport'] },
  { test: /\b(garden|gardening|backyard|back yard|yard work|patio|porch|balcony|deck|terrace|outside in the)\b/i, hints: ['backyard', 'garden', 'yard', 'porch', 'balcony', 'patio', 'deck', 'terrace'] },
];

/** The room kinds this established activity happens in, or null when it names none. */
export function activitySpaceHints(activity) {
  const text = String(activity || '');
  if (!text.trim()) return null;
  const found = ACTIVITY_SPACES.find((entry) => entry.test.test(text));
  if (!found) return null;
  // The room the activity itself names is searched first, so "gardening in the backyard"
  // finds the backyard and "sitting on the porch" finds the porch — the place's own rooms
  // still decide whether either exists.
  const lower = norm(text);
  const named = found.hints.filter((h) => lower.includes(norm(h)));
  return [...named, ...found.hints.filter((h) => !named.includes(h))];
}

/**
 * The rooms an occupant's circumstances may be resolved against: the chosen space's own
 * rooms first, then the property's shared facilities — never another apartment's room.
 * A property with no configured spaces offers all of its own zones.
 */
function candidateZones(location, spaceId) {
  const all = (location?.zones || []).map((z) => z?.zone_name).filter(Boolean);
  const space = getOccupiedSpace(location, spaceId || null, null);
  const own = (space?.zoneNames || []).filter(Boolean);
  if (own.length === 0) return all;
  const shared = getSharedZoneNames(location).filter((n) => !own.some((o) => norm(o) === norm(n)));
  return [...own, ...shared];
}

/** The zone a person's own record says they occupy, when this place really has it. */
function recordedZone(person, zoneNames) {
  const name = norm(person?.presence_space_name);
  if (!name) return null;
  // A space left over from another place is never used to claim presence in this one.
  const spaceLocation = person?.presence_space_location_id;
  if (spaceLocation && person?.resolved_current_location_id && spaceLocation !== person.resolved_current_location_id) return null;
  return zoneNames.find((z) => norm(z) === name) || null;
}

/** The zone the person's established activity happens in, or null. */
function activityZone(location, spaceId, person) {
  const zoneNames = candidateZones(location, spaceId);
  if (zoneNames.length === 0) return null;
  const status = norm(person?.resolved_presence_status);
  const hints = ['sleeping', 'napping', 'passed_out'].includes(status)
    ? ['bedroom', 'bed room']
    : activitySpaceHints(person?.current_activity);
  if (!hints) return null;
  return matchZone(zoneNames, { suggested_zone: hints[0], zone_hints: hints });
}

/**
 * The space a watched scene opens in, from the people already here — or null when their
 * circumstances establish no particular room, in which case the scene keeps the place's
 * own default exactly as before.
 */
export function resolveOccupantSpace({ location, spaceId = null, occupants = [] } = {}) {
  if (!location) return null;
  const people = (occupants || []).filter((p) => p && p.id);
  if (people.length === 0) return null;
  const zoneNames = (location.zones || []).map((z) => z?.zone_name).filter(Boolean);
  if (zoneNames.length === 0) return null;

  for (const person of people) {
    const recorded = recordedZone(person, zoneNames);
    if (recorded) return recorded;
  }
  for (const person of people) {
    const zone = activityZone(location, spaceId, person);
    if (zone) return zone;
  }
  return null;
}

/**
 * A room a beat established, accepted only when it is a zone this place actually has.
 * Anything else is refused, so an invented room never becomes the scene's space.
 */
export function resolveEstablishedZone(location, zoneName) {
  const wanted = norm(zoneName);
  if (!wanted || !location) return null;
  return (location.zones || []).map((z) => z?.zone_name).filter(Boolean).find((z) => norm(z) === wanted) || null;
}