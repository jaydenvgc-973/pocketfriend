/**
 * timeAuthority.ts
 *
 * The clock a character's own day is read by.
 *
 * DigiSideLife already has two established time authorities: an account's Application Time
 * (TimeZoneSetting scope "account") and a World's own World Time (scope "world", keyed by
 * the World's location id). Eastern Time is the established fallback for both.
 *
 * Autonomous outings, routines and needs-driven activity are reasoned about on the clock of
 * the place the person is actually standing in — a character vacationing inside a World with
 * its own World Time is having that World's afternoon, not Eastern's. Nothing here changes an
 * instant or builds a second time system: it only decides which clock an activity is described
 * by, using the records that already hold those settings.
 */

export const DEFAULT_TIME_ZONE = 'America/New_York';

const WORLD_VENUE_TYPE = 'world';

function safeZone(value) {
  const zone = String(value || '').trim();
  if (!zone) return null;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return zone;
  } catch (_) {
    return null;
  }
}

function isWorldRecord(location) {
  return !!location && (location.venue_types || []).includes(WORLD_VENUE_TYPE);
}

function normalizeName(value) {
  return String(value || '').replace(/[^a-z0-9]+/gi, ' ').trim().toLowerCase();
}

/**
 * The World named by the presence itself.
 *
 * A contextual establishment inside a World is presented as "the place in the World" — that
 * name is the World association the presence carries. Reading it back keeps the person
 * geographically where they actually are.
 */
function worldFromPresenceName(name, places) {
  const key = normalizeName(name);
  if (!key) return null;
  return places.find((loc) => isWorldRecord(loc) && loc.name && key.includes(normalizeName(loc.name))) || null;
}

/**
 * Loads both existing authorities once per run.
 * One account map, one World map — no per-character queries in the movement loop.
 */
export async function loadTimeAuthorities(base44) {
  const [accountRows, worldRows] = await Promise.all([
    base44.asServiceRole.entities.TimeZoneSetting.filter({ scope: 'account' }, null, 500).catch(() => []),
    base44.asServiceRole.entities.TimeZoneSetting.filter({ scope: 'world' }, null, 200).catch(() => []),
  ]);

  const byAccount = new Map();
  for (const row of accountRows || []) {
    const email = String(row?.owner_email || '').toLowerCase();
    const zone = safeZone(row?.time_zone);
    if (email && zone) byAccount.set(email, zone);
  }

  const byWorld = new Map();
  for (const row of worldRows || []) {
    const zone = safeZone(row?.time_zone);
    if (row?.world_location_id && zone) byWorld.set(row.world_location_id, zone);
  }

  return { byAccount, byWorld };
}

/**
 * The World the character is currently inside, when they are inside one.
 * Their own current place decides it; the World they live in is the fallback. A place that
 * is not a World never stands in for one.
 */
export function currentWorld(char, userLocations = []) {
  const places = Array.isArray(userLocations) ? userLocations : [];
  const currentId = char?.resolved_current_location_id;
  if (currentId && currentId !== 'rabbit_hole') {
    const here = places.find((loc) => loc?.id === currentId);
    if (isWorldRecord(here)) return here;
  }

  // ── A RABBIT HOLE DOES NOT MOVE THEM OUT OF THEIR WORLD ──────────────────
  // An off-screen establishment inside a World keeps that World as the person's geographical
  // context: the presence itself names it. Only when no World is named does the World they
  // live in serve as the fallback — a vacation World must never be replaced by the home World
  // simply because they stepped into a contextual place.
  const fromPresence = worldFromPresenceName(char?.resolved_current_location_name, places);
  if (fromPresence) return fromPresence;

  const homeId = char?.current_home_location_id;
  if (homeId) {
    const home = places.find((loc) => loc?.id === homeId);
    if (isWorldRecord(home)) return home;
  }
  return null;
}

/**
 * The character's applicable clock: their World's World Time when they are inside a World
 * that has one, otherwise their account's Application Time, otherwise Eastern Time.
 */
export function characterClock(char, authorities, userLocations = []) {
  const world = currentWorld(char, userLocations);
  const worldZone = world ? authorities?.byWorld?.get(world.id) : null;
  const zone = worldZone
    || authorities?.byAccount?.get(String(char?.owner_email || '').toLowerCase())
    || DEFAULT_TIME_ZONE;

  const now = new Date();
  return {
    time_zone: zone,
    world_name: world?.name || null,
    world_id: world?.id || null,
    clock: now.toLocaleTimeString('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit', hour12: true }),
    clock_label: worldZone
      ? `${world?.name || 'the World'} World Time`
      : (zone === DEFAULT_TIME_ZONE ? 'Eastern Time' : 'Application Time'),
  };
}