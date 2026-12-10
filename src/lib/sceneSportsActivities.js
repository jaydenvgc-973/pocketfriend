/**
 * sceneSportsActivities.js — the eight authorized sports and recreational activities.
 *
 * These are ordinary Scene activities, defined in the same shape every other activity
 * uses, so they run through the existing strip, the existing participant selector and
 * the existing activity-triggered image generation. Nothing here is a second activity
 * system, a venue classification or an image pipeline.
 *
 * WHICH ACTIVITIES A PLACE OFFERS
 * A venue type does not decide by itself that a facility exists, and a facility is never
 * invented. An activity is offered when EITHER
 *   - the place itself provides it by its kind (a bowling alley has lanes, a school has a
 *     gym and fields, a sports bar has a table), OR
 *   - the place actually holds the equipment or the space, read from the names and
 *     descriptions the user already wrote for the location, its zones, its residences and
 *     its businesses ("Man Cave", "game room", "pool table", "tennis court").
 * So a home with a pool table offers Play Pool, and a home without one does not.
 *
 * INDOOR / OUTDOOR
 * The user's existing physical-setting designation decides. An indoor-only activity is
 * never offered in a space designated outdoors, and an unset setting never blocks anything.
 *
 * PLAY POOL IS BILLIARDS. It is never swimming, and it never touches the existing
 * swimming activity (hotel_pool / pool use), which keeps its own behaviour untouched.
 */

import { physicalSettingFor } from './physicalSetting.js';
import { getOccupiedSpace, getSharedZoneNames } from './sceneActivityZoneResolver.js';

// Venue kinds whose open ground is itself the facility — a park is somewhere to play.
const OPEN_OUTDOOR_KINDS = new Set([
  'park', 'outdoor', 'public', 'city', 'neighborhood', 'district', 'slums', 'campus',
  'street', 'beach', 'plaza', 'public_square_plaza', 'courtyard', 'trail', 'field',
]);

// Venue kinds that provide playing surfaces by what they are. They are kept apart so a
// gym is never credited with a recreation room's table, and a school is never credited
// with a bowling lane.
const GYM_KINDS = ['gym', 'gymnasium', 'fitness', 'fitness_center', 'health_club', 'athletic_club', 'country_club'];
const COMMUNITY_KINDS = ['recreation_center', 'rec_center', 'community_center', 'community', 'youth_center', 'drop_in_center'];
const SCHOOL_KINDS = ['school', 'high_school', 'elementary_school', 'middle_school', 'college', 'university', 'academy'];
const FIELD_KINDS = ['sports_complex', 'stadium', 'athletic_field', 'sports_field'];
const BAR_KINDS = ['sports_bar', 'bar_and_grill', 'bar_grill', 'bar', 'pub', 'tavern', 'dive_bar', 'brewery', 'pool_hall', 'billiard_hall', 'billiards_hall', 'game_room', 'arcade'];

/**
 * The authorized activities.
 *
 *   setting      — 'indoor' (never outdoors) or 'both'
 *   openOutdoor  — open outdoor ground supports it
 *   venueKinds   — venue kinds that provide it by their own kind
 *   keywords     — facility evidence in text the user already wrote
 */
export const SPORTS_ACTIVITY_DEFS = [
  {
    id: 'play_pool',
    label: 'Play Pool',
    emoji: '🎱',
    setting: 'indoor',
    openOutdoor: false,
    venueKinds: [...BAR_KINDS, ...COMMUNITY_KINDS],
    keywords: ['pool table', 'pool tables', 'billiard', 'billiards', 'snooker', 'pool hall', 'pool room', 'billiard room', 'game room', 'games room', 'recreation room', 'rec room', 'man cave', 'cue rack', 'cue stick'],
  },
  {
    id: 'bowl',
    label: 'Bowl',
    emoji: '🎳',
    setting: 'indoor',
    openOutdoor: false,
    venueKinds: ['bowling', 'bowling_alley', 'bowling_center', 'bowling_lanes', 'entertainment_venue', 'amusement_center'],
    keywords: ['bowling', 'bowling alley', 'bowling lane', 'bowling lanes', 'bowling center', 'tenpin', 'lanes'],
  },
  {
    id: 'play_basketball',
    label: 'Play Basketball',
    emoji: '🏀',
    setting: 'both',
    openOutdoor: true,
    venueKinds: [...GYM_KINDS, ...SCHOOL_KINDS, ...COMMUNITY_KINDS, ...FIELD_KINDS, 'basketball_court', 'sports_court', 'recreation_center'],
    keywords: ['basketball', 'basketball court', 'basketball hoop', 'basketball hoops', 'hoop', 'hoops', 'backboard', 'half court', 'half-court', 'sports court', 'fitness center', 'fitness centre'],
  },
  {
    id: 'play_tennis',
    label: 'Play Tennis',
    emoji: '🎾',
    setting: 'both',
    openOutdoor: true,
    venueKinds: ['tennis_club', 'tennis_center', ...FIELD_KINDS, 'country_club', ...SCHOOL_KINDS, ...GYM_KINDS],
    keywords: ['tennis', 'tennis court', 'tennis courts', 'racket', 'racquet', 'backboard'],
  },
  {
    id: 'play_table_tennis',
    label: 'Play Table Tennis',
    emoji: '🏓',
    setting: 'both',
    openOutdoor: false,
    venueKinds: [...GYM_KINDS, ...SCHOOL_KINDS, ...BAR_KINDS, ...COMMUNITY_KINDS],
    keywords: ['table tennis', 'ping pong', 'ping-pong', 'pingpong', 'table tennis table', 'paddle', 'paddles'],
  },
  {
    id: 'play_volleyball',
    label: 'Play Volleyball',
    emoji: '🏐',
    setting: 'both',
    openOutdoor: true,
    venueKinds: [...GYM_KINDS, ...SCHOOL_KINDS, ...COMMUNITY_KINDS, 'beach', ...FIELD_KINDS],
    keywords: ['volleyball', 'volley ball', 'volleyball court', 'volleyball net'],
  },
  {
    id: 'play_baseball',
    label: 'Play Baseball',
    emoji: '⚾',
    setting: 'both',
    openOutdoor: true,
    venueKinds: ['baseball_field', 'batting_cage', ...FIELD_KINDS, ...SCHOOL_KINDS],
    keywords: ['baseball', 'baseball field', 'baseball diamond', 'softball', 'batting cage', 'dugout', 'backstop', 'diamond'],
  },
  {
    id: 'play_soccer',
    label: 'Play Soccer',
    emoji: '⚽',
    setting: 'both',
    openOutdoor: true,
    venueKinds: [...FIELD_KINDS, ...SCHOOL_KINDS, ...GYM_KINDS, ...COMMUNITY_KINDS],
    keywords: ['soccer', 'soccer field', 'soccer pitch', 'pitch', 'goal', 'goals', 'goalposts', 'field', 'sports field', 'athletic field', 'turf'],
  },
  {
    id: 'play_football',
    label: 'Play Football',
    emoji: '🏈',
    setting: 'both',
    openOutdoor: true,
    venueKinds: [...FIELD_KINDS, ...SCHOOL_KINDS, ...GYM_KINDS, ...COMMUNITY_KINDS],
    keywords: ['football', 'football field', 'gridiron', 'end zone', 'goalposts', 'goal posts', 'field', 'sports field', 'athletic field', 'practice field'],
  },
];

/** Every text field the user has already written about this place and its spaces. */
function facilityText(location, venue, activeZone) {
  const parts = [];
  const push = (v) => { if (typeof v === 'string' && v.trim()) parts.push(v.toLowerCase()); };
  const pushArr = (arr) => { if (Array.isArray(arr)) arr.forEach(push); };

  for (const source of [venue, location]) {
    if (!source) continue;
    push(source.name);
    push(source.description);
    push(source.venue_identity);
    push(source.business_type);
    push(source.business_category);
    push(source.category);
    pushArr(source.keywords);
    pushArr(source.subtype);
    pushArr(source.business_types?.map?.((t) => t?.type));
    (source.zones || []).forEach((z) => {
      push(z?.zone_name);
      push(z?.zone_description);
    });
    (source.environments || []).forEach((e) => {
      push(e?.name);
      push(e?.residence_type);
      pushArr(e?.zone_names);
    });
    (source.residential_units || []).forEach((u) => {
      push(u?.unit_name);
      push(u?.residence_type);
      pushArr(u?.zone_names);
      push(u?.zone_name);
    });
    (source.workplaces || []).forEach((w) => {
      push(w?.name);
      push(w?.description);
      push(w?.business_type);
      pushArr(w?.zone_names);
      (w?.business_types || []).forEach((t) => push(t?.type));
    });
  }

  // The space the scene is actually in is the strongest evidence there is.
  push(activeZone);
  return parts.join(' | ');
}

/** The venue kinds this place carries, for kind-based availability. */
function venueKinds(location, venue) {
  const kinds = new Set();
  const add = (v) => {
    if (!v) return;
    const key = String(v).toLowerCase().replace(/[\s\-&]+/g, '_').replace(/_+/g, '_');
    if (key) kinds.add(key);
  };
  for (const source of [venue, location]) {
    if (!source) continue;
    add(source.category);
    add(source.business_category);
    add(source.business_type);
    (Array.isArray(source.subtype) ? source.subtype : [source.subtype]).forEach(add);
    (source.business_types || []).forEach((t) => add(t?.type));
  }
  return kinds;
}

/** True when any of these kinds appears in the set, allowing partial matches. */
// Matching is on whole tokens, so 'bar' matches 'sports_bar' but never 'barber', and
// 'school' matches 'high_school'.
function kindIs(kind, wanted) {
  return kind === wanted
    || kind.startsWith(`${wanted}_`)
    || kind.endsWith(`_${wanted}`)
    || kind.includes(`_${wanted}_`);
}

function matchesKinds(kinds, wanted) {
  for (const w of wanted) {
    for (const k of kinds) {
      if (kindIs(k, w)) return true;
    }
  }
  return false;
}

function hasOpenOutdoor(kinds) {
  for (const open of OPEN_OUTDOOR_KINDS) {
    for (const k of kinds) {
      if (kindIs(k, open)) return true;
    }
  }
  return false;
}

/**
 * WHAT ONE INTERNAL SPACE ITSELF PROVIDES — read only from that space's own records: its
 * name, its description, its rooms and its businesses. A hotel room is a room: the hotel
 * around it, its other facilities and its shared courts are never part of this text, so a
 * suite can never inherit a volleyball court that sits elsewhere in the building.
 */
function spaceText(location, space, activeZone) {
  if (!location || !space) return '';
  const parts = [];
  const push = (v) => { if (typeof v === 'string' && v.trim()) parts.push(v.toLowerCase()); };
  const pushArr = (arr) => { if (Array.isArray(arr)) arr.forEach(push); };

  if (space.kind === 'unit') {
    const unit = (location.residential_units || []).find((u) => u.unit_id === space.spaceId);
    if (unit) {
      push(unit.unit_name);
      push(unit.residence_type);
      push(unit.description);
      push(unit.zone_name);
      pushArr(unit.zone_names);
      (unit.zone_descriptions || []).forEach((z) => { push(z?.zone_name); push(z?.description); });
    }
  } else if (space.kind === 'workplace') {
    const workplace = (location.workplaces || []).find((w) => `workspace:${w.workplace_id}` === space.spaceId);
    if (workplace) {
      push(workplace.name);
      push(workplace.description);
      push(workplace.business_type);
      pushArr(workplace.business_types?.map?.((t) => t?.type));
      pushArr(workplace.zone_names);
      (workplace.zone_descriptions || []).forEach((z) => { push(z?.zone_name); push(z?.description); });
    }
  } else if (space.kind === 'environment') {
    const id = String(space.spaceId).replace('environment:', '');
    const env = (location.environments || []).find((e) => e.id === id);
    if (env) {
      push(env.name);
      push(env.residence_type);
      push(env.type);
      pushArr(env.zone_names);
    }
  }

  // The room the scene is actually standing in, when that room belongs to this space.
  const zone = String(activeZone || '').trim().toLowerCase();
  if (zone && (space.zoneNames || []).some((n) => String(n).trim().toLowerCase() === zone)) {
    push(activeZone);
    const record = (location.zones || []).find((z) => String(z.zone_name || '').trim().toLowerCase() === zone);
    if (record) push(record.zone_description);
  }
  return parts.join(' | ');
}

/** The venue kinds one space itself carries (only a business carries venue kinds). */
function spaceKinds(location, space) {
  const kinds = new Set();
  if (!space || space.kind !== 'workplace') return kinds;
  const workplace = (location.workplaces || []).find((w) => `workspace:${w.workplace_id}` === space.spaceId);
  if (!workplace) return kinds;
  const add = (v) => {
    if (!v) return;
    const key = String(v).toLowerCase().replace(/[\s\-&]+/g, '_').replace(/_+/g, '_');
    if (key) kinds.add(key);
  };
  add(workplace.business_category);
  add(workplace.business_type);
  (workplace.business_types || []).forEach((t) => add(t?.type));
  return kinds;
}

/** Does one space, by its own records, actually provide this activity? */
function spaceProvides(def, location, space, activeZone) {
  if (!space) return false;
  const text = spaceText(location, space, activeZone);
  if (def.keywords.some((word) => text.includes(word))) return true;
  return matchesKinds(spaceKinds(location, space), def.venueKinds);
}

/**
 * THE APPROVED RECREATIONAL SPACES INSIDE THIS PROPERTY for one activity — the places that
 * already exist and whose own names, descriptions or rooms say they provide it: a shared
 * zone the property keeps ("Tennis Court"), a business (a bowling alley, a gym), or a
 * configured residence with the facility in it (a game room with a pool table).
 *
 * Nothing is invented: a space qualifies only through evidence the user already wrote, and
 * the space the scene already occupies is never offered as a destination.
 */
export function sportSpacesForActivity(location, def, occupiedSpace = null) {
  if (!location || !def) return [];
  const spaces = [];
  const seen = new Set();
  const occupiedId = occupiedSpace?.spaceId || null;
  const add = (spaceId, label, zoneName) => {
    if (!spaceId || !label) return;
    if (occupiedId && spaceId === occupiedId) return;
    const key = String(spaceId);
    if (seen.has(key)) return;
    seen.add(key);
    spaces.push({ spaceId: key, zoneName: zoneName || null, label });
  };

  // Shared facilities: rooms the property keeps for everyone (no residence or business owns them).
  getSharedZoneNames(location).forEach((zoneName) => {
    const record = (location.zones || []).find((z) => String(z.zone_name || '').trim().toLowerCase() === String(zoneName).trim().toLowerCase());
    const text = `${zoneName} ${record?.zone_description || ''}`.toLowerCase();
    if (def.keywords.some((word) => text.includes(word))) add(`zone:${zoneName}`, zoneName, zoneName);
  });

  // A business inside the property that provides it by its own kind or its own rooms.
  (location.workplaces || []).forEach((workplace) => {
    if (!workplace?.workplace_id) return;
    const space = { spaceId: `workspace:${workplace.workplace_id}`, kind: 'workplace', label: workplace.name, zoneNames: workplace.zone_names || [] };
    if (!spaceProvides(def, location, space, null)) return;
    const zone = (workplace.zone_names || []).find((z) => def.keywords.some((word) => String(z).toLowerCase().includes(word))) || workplace.zone_names?.[0] || null;
    add(`workspace:${workplace.workplace_id}`, workplace.name, zone);
  });

  // A configured residence that itself holds the facility (a game room, a home gym).
  (location.residential_units || []).forEach((unit) => {
    if (!unit?.unit_id) return;
    const space = { spaceId: unit.unit_id, kind: 'unit', label: unit.unit_name, zoneNames: [...(unit.zone_names || []), unit.zone_name].filter(Boolean) };
    if (!spaceProvides(def, location, space, null)) return;
    const zone = space.zoneNames.find((z) => def.keywords.some((word) => String(z).toLowerCase().includes(word))) || null;
    add(unit.unit_id, unit.unit_name, zone);
  });

  // A configured communal space that holds it.
  (location.environments || []).forEach((env) => {
    if (!env?.id) return;
    const space = { spaceId: `environment:${env.id}`, kind: 'environment', label: env.name, zoneNames: env.zone_names || [] };
    if (!spaceProvides(def, location, space, null)) return;
    const zone = (env.zone_names || []).find((z) => def.keywords.some((word) => String(z).toLowerCase().includes(word))) || null;
    add(`communal:${env.id}`, env.name, zone);
  });

  return spaces;
}

/** Does the whole property provide this activity (the scene is not inside one space)? */
function propertyProvides(def, location, venue, activeZone) {
  const kinds = venueKinds(location, venue);
  const text = facilityText(location, venue, activeZone);
  if (def.keywords.some((word) => text.includes(word))) return true;
  if (def.openOutdoor && hasOpenOutdoor(kinds)) return true;
  return matchesKinds(kinds, def.venueKinds);
}

/**
 * The sports and recreational activities this place actually offers, ready for the
 * existing strip. Each one is performed by chosen people (requires_actor), costs nothing,
 * and never sets a suggested zone — the picture is drawn in the space the scene is in.
 *
 * INSIDE ONE SPACE the activity is available only when that space itself provides it, or
 * when the property already holds an approved recreational space for it — in which case
 * `sport_here` is false and `sport_spaces` names the destination(s) so the existing
 * movement can take the participants there first. A space that provides nothing and a
 * property that holds nothing never offers the activity at all.
 *
 * @param {object} location    the LocationReference
 * @param {object} venue       the location, or the business whose zones the scene is in
 * @param {string|null} activeZone
 * @param {object} options     { spaceId } — the internal space the scene occupies
 * @returns {Array} activity definitions (unclassified — the caller classifies them)
 */
export function resolveSportsActivities(location, venue, activeZone = null, options = {}) {
  if (!location) return [];

  const space = getOccupiedSpace(location, options.spaceId || null, activeZone);
  const setting = physicalSettingFor(location, activeZone);

  return SPORTS_ACTIVITY_DEFS
    .filter((def) => {
      // An indoor-only activity is never offered in a space designated outdoors.
      if (def.setting === 'indoor' && setting === 'outdoor') return false;
      if (!space) return propertyProvides(def, location, venue, activeZone);
      // Inside one space: it happens here, or it needs one of the property's approved spaces.
      if (spaceProvides(def, location, space, activeZone)) return true;
      return sportSpacesForActivity(location, def, space).length > 0;
    })
    .map((def) => {
      const here = space ? spaceProvides(def, location, space, activeZone) : true;
      const approvedSpaces = here ? [] : sportSpacesForActivity(location, def, space);
      return {
        id: def.id,
        label: def.label,
        emoji: def.emoji,
        cost: 0,
        type: 'functional',
        // The people who take part are chosen through the existing actor selector.
        requires_actor: true,
        sport_activity: true,
        // Performed where the characters already are, or moved to an approved space first.
        sport_here: here,
        sport_spaces: approvedSpaces,
      };
    });
}