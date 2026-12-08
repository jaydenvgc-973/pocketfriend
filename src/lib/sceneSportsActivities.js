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
 * The sports and recreational activities this place actually offers, ready for the
 * existing strip. Each one is performed by chosen people (requires_actor), costs nothing,
 * and never sets a suggested zone — the picture is drawn in the space the scene is in.
 *
 * @param {object} location    the LocationReference
 * @param {object} venue       the location, or the business whose zones the scene is in
 * @param {string|null} activeZone
 * @returns {Array} activity definitions (unclassified — the caller classifies them)
 */
export function resolveSportsActivities(location, venue, activeZone = null) {
  if (!location) return [];

  const kinds = venueKinds(location, venue);
  const text = facilityText(location, venue, activeZone);
  const setting = physicalSettingFor(location, activeZone);
  const openOutdoor = hasOpenOutdoor(kinds);

  return SPORTS_ACTIVITY_DEFS
    .filter((def) => {
      // An indoor-only activity is never offered in a space designated outdoors.
      if (def.setting === 'indoor' && setting === 'outdoor') return false;

      const evidence = def.keywords.some((word) => text.includes(word));
      if (evidence) return true;
      if (def.openOutdoor && openOutdoor) return true;
      return matchesKinds(kinds, def.venueKinds);
    })
    .map((def) => ({
      id: def.id,
      label: def.label,
      emoji: def.emoji,
      cost: 0,
      type: 'functional',
      // The people who take part are chosen through the existing actor selector.
      requires_actor: true,
      sport_activity: true,
    }));
}