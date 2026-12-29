/**
 * sceneEstablishedSpace — WHERE EACH PERSON ACTUALLY IS, AND WHERE A WATCHED SCENE OPENS.
 *
 * Opening a place to WATCH the people in it is not an arrival: nobody walks in, and the
 * property's point of entry is not where they are. This resolves physical space from what
 * people's own records already establish, using only existing data — never a new location
 * system and never a move.
 *
 * THREE LEVELS ARE KEPT APART, because a shared location is not a shared room:
 *
 *   resolved location   the property a person is at (their own presence record);
 *   internal space      the apartment, room, workplace or communal space they are inside
 *                       (presence_space_id — an IDENTIFIER OF A SPACE, never of a room);
 *   physical zone       the room of that space they are standing in, resolved per person
 *                       from: a movement this scene actually established, what their own
 *                       activity literally says, their established sleeping space when they
 *                       are asleep, and what they are doing.
 *
 * Five people at one residence can therefore be in five different rooms, and viewing one
 * room never pulls the others into it.
 */
import { getOccupiedSpace, getSharedZoneNames, matchZone } from '@/lib/sceneActivityZoneResolver';
import { readZoneAssignment, sleepZoneKey, zoneNamesOf } from '@/lib/zoneAssignments';
import { getUnitForCharacter } from '@/lib/residentialUnits';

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

/**
 * A room named literally in the activity text. "Fell asleep on the sofa" is the sofa, not
 * an assigned bedroom; "passed out in the kitchen" is the kitchen. These are the words a
 * person uses for a place, so the earliest one in the sentence wins.
 */
const PLACE_WORDS = [
  { words: ['sofa', 'couch', 'living room', 'lounge', 'tv room', 'front room'], hints: ['living', 'lounge', 'sofa', 'couch'] },
  { words: ['kitchen', 'kettle', 'stove', 'fridge', 'sink'], hints: ['kitchen', 'galley'] },
  { words: ['bathroom', 'shower', 'bath', 'toilet', 'washroom'], hints: ['bath', 'shower', 'bathroom'] },
  { words: ['bedroom', 'bed room', 'in bed'], hints: ['bedroom', 'bed room'] },
  { words: ['office', 'desk', 'study'], hints: ['office', 'study', 'desk'] },
  { words: ['garage', 'carport'], hints: ['garage', 'carport'] },
  { words: ['balcony'], hints: ['balcony'] },
  { words: ['porch'], hints: ['porch'] },
  { words: ['patio'], hints: ['patio'] },
  { words: ['backyard', 'back yard', 'yard', 'garden'], hints: ['yard', 'garden', 'backyard'] },
  { words: ['dining room', 'dining table', 'at the table'], hints: ['dining'] },
];

const SLEEPING_STATUSES = new Set(['sleeping', 'napping', 'passed_out']);

/**
 * The room kinds a person's OWN accommodation may offer them for sleep. These are search
 * terms, never a catalogue of permitted sleeping arrangements: whatever their own space
 * calls the place someone sleeps — a bedroom, a bunk, a cot, a tent, a dormitory, a sofa —
 * is what they resolve to. A room belonging to another household of the same property is
 * never among the candidates.
 */
const SLEEPING_SPACE_HINTS = [
  'bedroom', 'bed room', 'bunk', 'cot', 'tent', 'dorm', 'sleeping', 'mattress',
  'hammock', 'sofa', 'couch', 'crib', 'daybed',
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

/** The room a person's own words place them in, from the activity text itself. */
function namedPlaceZone(zoneNames, activity) {
  const text = norm(activity);
  if (!text || zoneNames.length === 0) return null;
  let best = null;
  for (const entry of PLACE_WORDS) {
    for (const word of entry.words) {
      const index = text.indexOf(word);
      if (index === -1) continue;
      if (!best || index < best.index) best = { index, hints: entry.hints };
    }
  }
  if (!best) return null;
  return matchZone(zoneNames, { suggested_zone: best.hints[0], zone_hints: best.hints });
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

/**
 * THE ROOMS OF ONE PERSON'S OWN ACCOMMODATION.
 *
 * A person is inside a space that is theirs: the space the scene is already in, the space
 * their own presence record names (an apartment, a tent, a cell, a hotel room), or the
 * residence they live in. Their own rooms come first, then the property's SHARED facilities
 * — a communal bathroom, a shared living room — and never a room another household owns.
 *
 * Sharing a parent property is not sharing a room: a World containing several residences,
 * tents and encampments does not make every bedroom inside it available to everyone in it.
 * Null when nothing establishes an accommodation of their own here, and the caller then
 * keeps the property-level resolution.
 */
function personalZones(location, spaceId, person) {
  // THE PERSON'S OWN RECORD DECIDES WHICH SPACE IS THEIRS — never the space on screen. A
  // space left over from another place is not used, and a resident is never measured against
  // another household's rooms merely because those are the ones being viewed.
  const recorded = person?.presence_space_id && person?.presence_space_location_id === location.id
    ? getOccupiedSpace(location, person.presence_space_id, person.presence_space_name)
    : null;
  // Then the residence they actually live in, so someone with no recorded space still
  // resolves inside their own accommodation while somebody else's rooms are on screen.
  const unit = recorded ? null : getUnitForCharacter(location, person?.id);
  // Only a person with neither is resolved against the space being viewed.
  const scene = recorded || unit || !spaceId ? null : getOccupiedSpace(location, spaceId, null);
  const own = (recorded?.zoneNames?.length
    ? recorded.zoneNames
    : unit ? zoneNamesOf(unit) : scene?.zoneNames || []).filter(Boolean);
  if (own.length === 0) return null;
  const shared = getSharedZoneNames(location).filter((n) => !own.some((o) => norm(o) === norm(n)));
  return [...own, ...shared];
}

/** A space label (an apartment, a business) is never a room name. */
function isSpaceLabel(location, name) {
  const wanted = norm(name);
  if (!wanted) return false;
  const spaces = [
    ...(location?.residential_units || []).map((u) => u?.unit_name),
    ...(location?.workplaces || []).map((w) => w?.name),
    ...(location?.environments || []).map((e) => e?.name),
  ].filter(Boolean).map(norm);
  return spaces.includes(wanted);
}

/**
 * The zone a person's own record says they occupy — only when it names a room this place
 * really has, and only when it is not the label of an apartment or a business.
 */
function recordedZone(location, person, zoneNames) {
  const name = norm(person?.presence_space_name);
  if (!name) return null;
  // A space left over from another place is never used to claim presence in this one.
  const spaceLocation = person?.presence_space_location_id;
  if (spaceLocation && person?.resolved_current_location_id && spaceLocation !== person.resolved_current_location_id) return null;
  if (isSpaceLabel(location, person.presence_space_name)) return null;
  return zoneNames.find((z) => norm(z) === name) || null;
}

/**
 * WHERE ONE PERSON PHYSICALLY IS, as a room of this place — or null when nothing credible
 * establishes a particular room.
 *
 * Precedence is physical truth first, preferred placement last:
 *   1. a movement this scene actually established (the newest circumstance wins);
 *   2. the room their own activity literally names (the sofa, the kitchen, the desk);
 *   3. asleep: their own established sleeping space, then the primary bedroom;
 *   4. what they are actually doing;
 *   5. a recorded space name, only when it is a room of this property.
 *
 * A preferred sleeping space never overrides an established circumstance: someone asleep on
 * the sofa stays on the sofa.
 */
export function resolvePersonSpace({ location, spaceId = null, person, zoneNames = null, moves = null } = {}) {
  if (!location || !person?.id) return null;
  const zones = zoneNames || candidateZones(location, spaceId);
  if (zones.length === 0) return null;
  // THE ROOMS THAT ARE ACTUALLY THEIRS. Their own accommodation's rooms and the property's
  // shared facilities — never a room another household of the same property owns.
  const shared = getSharedZoneNames(location);
  const own = zoneNames
    ? zones
    : (personalZones(location, spaceId, person) || (shared.length > 0 ? shared : zones));

  const moved = moves && typeof moves.get === 'function' ? moves.get(person.id) : null;
  if (moved) {
    const established = zones.find((z) => norm(z) === norm(moved));
    if (established) return established;
  }

  const named = namedPlaceZone(own, person.current_activity);
  if (named) return named;

  if (SLEEPING_STATUSES.has(norm(person.resolved_presence_status))) {
    // ASLEEP IS A STATE, NOT A ROOM. Their own established sleeping space inside their own
    // accommodation decides where they are sleeping — the bed, bunk, cot, tent, dormitory or
    // sofa that space actually has. Sleeping never means "a bedroom", and never means
    // somebody else's bedroom.
    // A room their own record already establishes is where they actually are: asleep on a
    // friend's sofa is that sofa, never a bedroom of the household they are visiting, and
    // never a preferred bedroom somewhere they are not.
    const recordedRoom = recordedZone(location, person, own);
    if (recordedRoom) return recordedRoom;
    const assigned = readZoneAssignment(location.resident_housing_context, sleepZoneKey(person.id));
    const assignedZone = assigned ? own.find((z) => norm(z) === norm(assigned)) : null;
    if (assignedZone) return assignedZone;
    const sleepingSpace = matchZone(own, { suggested_zone: 'bedroom', zone_hints: SLEEPING_SPACE_HINTS });
    if (sleepingSpace) return sleepingSpace;
    // Their accommodation has rooms, none of which reads as a sleeping space: the first of
    // their OWN rooms is still theirs. Another household's bedroom is never offered.
    return own[0] || null;
  }

  const hints = activitySpaceHints(person.current_activity);
  if (hints) {
    const zone = matchZone(own, { suggested_zone: hints[0], zone_hints: hints });
    if (zone) return zone;
  }
  return recordedZone(location, person, own);
}

/** The room a person's established activity happens in, or null. */
function activityZone(location, spaceId, person, moves) {
  return resolvePersonSpace({ location, spaceId, person, moves });
}

/**
 * The space a watched scene opens in, from the people already here — or null when their
 * circumstances establish no particular room, in which case the caller keeps the place's
 * own default.
 */
export function resolveOccupantSpace({ location, spaceId = null, occupants = [], moves = null } = {}) {
  if (!location) return null;
  const people = (occupants || []).filter((p) => p && p.id);
  if (people.length === 0) return null;
  const zoneNames = (location.zones || []).map((z) => z?.zone_name).filter(Boolean);
  if (zoneNames.length === 0) return null;

  for (const person of people) {
    const zone = activityZone(location, spaceId, person, moves);
    if (zone) return zone;
  }
  return null;
}

/**
 * The place's shared living space: where people gather when nothing establishes a room.
 * A residence opens here rather than at its point of entry; a place with no living room
 * keeps its own first zone, exactly as before.
 */
export function commonSpaceZone(location) {
  const zones = (location?.zones || []).map((z) => z?.zone_name).filter(Boolean);
  if (zones.length === 0) return null;
  const living = matchZone(zones, {
    suggested_zone: 'living room',
    zone_hints: ['living', 'lounge', 'common room', 'family room', 'great room', 'sitting room'],
  });
  if (living) return living;
  // No living room configured: an interior room of the property, never its yard, porch or
  // parking area — an occupied residence does not open outside.
  const outside = /\b(yard|garden|porch|balcony|patio|deck|terrace|garage|driveway|parking|street|sidewalk|entrance|access)\b/i;
  return zones.find((z) => !outside.test(z)) || zones[0];
}

const isRealCharacter = (p) => !!p?.id && p.isNpc !== true && !String(p.id).startsWith('npc_');

/**
 * WHO BELONGS IN THE ROOM ON SCREEN.
 *
 * Each person is resolved on their own, so viewing one room shows that room's occupants and
 * nobody else's. Returns null when the place holds no room information at all — then nothing
 * is filtered and the scene behaves exactly as it always has.
 *
 *   observing:  their own room, and — when nothing establishes a room — the place's shared
 *               living space only, never every room the observer looks into;
 *   taking part: the user's own selected room is authoritative, and only a movement this
 *               scene actually established takes someone out of it.
 */
export function viewedRoomIds({
  location, spaceId = null, people = [], viewedZone = null, moves = null,
  alwaysIds = [], observeMode = true,
} = {}) {
  const list = (people || []).filter((p) => p?.id);
  if (!location) return null;
  const common = commonSpaceZone(location);
  const view = norm(viewedZone || common);
  if (!view) return null;

  if (!observeMode) {
    if (!moves || moves.size === 0) return null;
    const allowed = new Set(list.map((p) => p.id));
    moves.forEach((zone, id) => { if (norm(zone) !== view) allowed.delete(id); });
    return allowed;
  }

  const zones = new Map();
  list.forEach((p) => { if (isRealCharacter(p)) zones.set(p.id, resolvePersonSpace({ location, spaceId, person: p, moves })); });
  if ([...zones.values()].filter(Boolean).length === 0 || !common) return null;

  const keep = new Set((alwaysIds || []).filter(Boolean));
  // PHYSICAL PRESENCE IN THIS VERY SPACE. Someone whose own record names the room on screen
  // is in it, whatever room kind the place's zones suggest: a patient in their room is in
  // that room even when nothing else establishes a zone for them, and the room they occupy is
  // never shown empty. A space left over from another place is never used.
  list.forEach((p) => {
    if (!spaceId || !p?.presence_space_id || p.presence_space_id !== spaceId) return;
    if (p.presence_space_location_id && p.presence_space_location_id !== location.id) return;
    keep.add(p.id);
  });
  zones.forEach((zone, id) => {
    if (zone) { if (norm(zone) === view) keep.add(id); return; }
    if (view === norm(common)) keep.add(id);
  });
  // Background people of the venue hold no room record: the place's own staff are not
  // removed from the room they are working in.
  list.forEach((p) => { if (!isRealCharacter(p)) keep.add(p.id); });
  return keep;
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

/* ── MOVEMENTS THIS SCENE ESTABLISHED ────────────────────────────────────────
   A beat that actually puts someone in a room records it here, per person, for this
   scene only. It is not a record on the character, not a new movement system and not a
   schedule: it is what this scene has already shown, and the next picture and the next
   cast are read from it. */
const SCENE_MOVES = new Map();

const moveKey = (locationId, spaceId, characterId) => `${locationId || ''}|${spaceId || ''}|${characterId}`;

/** The movements this scene has established, keyed by character id. */
export function getSceneSpaceMoves(locationId, spaceId = null) {
  const moves = new Map();
  const prefix = `${locationId || ''}|${spaceId || ''}|`;
  SCENE_MOVES.forEach((zone, key) => {
    if (key.startsWith(prefix)) moves.set(key.slice(prefix.length), zone);
  });
  return moves;
}

/**
 * Records the movements a beat established, each against the person who actually moved.
 * `people` is the roster the names are resolved against, so a movement is never attributed
 * to whoever happens to share a first name. Returns the room the scene's own people moved
 * into, which is the space now on screen — a mere mention of someone else's whereabouts
 * never moves the scene.
 */
export function applySceneSpaceMoves(entries, { location, spaceId = null, people = [] } = {}) {
  if (!location || !Array.isArray(entries) || entries.length === 0) return null;
  const roster = (people || []).filter((p) => p?.id && p.name);
  let movedInto = null;
  for (const entry of entries) {
    const zone = resolveEstablishedZone(location, entry?.space || entry?.room);
    const name = norm(entry?.character_name || entry?.name);
    if (!zone || !name) continue;
    const person = roster.find((p) => norm(p.name) === name);
    if (!person) continue;
    SCENE_MOVES.set(moveKey(location.id, spaceId, person.id), zone);
    if (entry?.kind !== 'whereabouts' && !movedInto) movedInto = zone;
  }
  return movedInto ? { zone: movedInto } : null;
}