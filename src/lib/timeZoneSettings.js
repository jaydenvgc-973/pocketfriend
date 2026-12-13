/**
 * timeZoneSettings.js — reading and writing the two time zone configurations.
 *
 * Application Time is one record per account (scope "account"), keyed by owner email.
 * World Time is one record per World (scope "world"), keyed by the World's own location id.
 *
 * Settings and Profile both call saveAccountTimeZone, so there is exactly one authoritative
 * Application Time for an account and no second copy that could disagree with it.
 *
 * A time zone never changes an instant. Everything here only decides which clock a stored
 * moment is read by.
 */

import { base44 } from "@/api/base44Client";
import { DEFAULT_TIME_ZONE, safeTimeZone, applicationTimeZone } from "./timeZone";
import { isWorldLocation } from "./worlds";

/** The account's own Application Time, defaulting to Eastern Time. */
export async function loadAccountTimeZone(email) {
  if (!email) return DEFAULT_TIME_ZONE;
  const rows = await base44.entities.TimeZoneSetting
    .filter({ scope: "account", owner_email: email })
    .catch(() => []);
  return applicationTimeZone({ user_time_zone: rows?.[0]?.time_zone });
}

/** Write the account's Application Time. One record per account, updated in place. */
export async function saveAccountTimeZone({ email, userId, timeZone }) {
  if (!email) return null;
  const zone = safeTimeZone(timeZone);
  const rows = await base44.entities.TimeZoneSetting
    .filter({ scope: "account", owner_email: email })
    .catch(() => []);
  if (rows?.[0]) return base44.entities.TimeZoneSetting.update(rows[0].id, { time_zone: zone });
  return base44.entities.TimeZoneSetting.create({
    scope: "account",
    owner_email: email,
    owner_user_id: userId || null,
    time_zone: zone,
  });
}

/** Every account's Application Time, by owner email — used when visiting someone's place. */
export async function loadAccountZoneMap() {
  const rows = await base44.entities.TimeZoneSetting.filter({ scope: "account" }).catch(() => []);
  const map = {};
  (rows || []).forEach((row) => {
    const email = String(row?.owner_email || "").toLowerCase();
    if (email) map[email] = safeTimeZone(row.time_zone);
  });
  return map;
}

/** Every World's own World Time, by World location id. */
export async function loadWorldZoneMap() {
  const rows = await base44.entities.TimeZoneSetting.filter({ scope: "world" }).catch(() => []);
  const map = {};
  (rows || []).forEach((row) => {
    if (row?.world_location_id) map[row.world_location_id] = safeTimeZone(row.time_zone);
  });
  return map;
}

/** Write one World's own World Time. One record per World, updated in place. */
export async function saveWorldTimeZone({ world, timeZone, email, userId }) {
  if (!world?.id) return null;
  const zone = safeTimeZone(timeZone);
  const rows = await base44.entities.TimeZoneSetting
    .filter({ scope: "world", world_location_id: world.id })
    .catch(() => []);
  if (rows?.[0]) {
    return base44.entities.TimeZoneSetting.update(rows[0].id, {
      time_zone: zone,
      world_name: world.name || rows[0].world_name || null,
    });
  }
  return base44.entities.TimeZoneSetting.create({
    scope: "world",
    owner_email: email || null,
    owner_user_id: userId || null,
    world_location_id: world.id,
    world_name: world.name || null,
    time_zone: zone,
  });
}

/**
 * The zone that governs a place.
 *
 *   - A World's own World Time governs it and everything inside it.
 *   - A standalone place is read by ITS OWNER's Application Time, never by the visitor's.
 *   - Anything with no owner time recorded stays on Eastern Time.
 */
export function resolveLocationTimeZone(location, { worldZones = {}, accountZones = {}, ownerZone = null } = {}) {
  if (!location) return DEFAULT_TIME_ZONE;
  // A World is read by its own World Time. When none has been configured it is on Eastern
  // Time — never on whichever account happens to be standing in it.
  if (isWorldLocation(location)) return safeTimeZone(worldZones[location.id] || location.time_zone);
  if (location.time_zone) return safeTimeZone(location.time_zone);
  // A standalone place is read by ITS OWNER's Application Time. The owner's configuration
  // is the one resolved here (readable through the server when it belongs to another
  // account); a visitor's Application Time never becomes it.
  const owner = String(location.owner_email || "").toLowerCase();
  if (ownerZone) return safeTimeZone(ownerZone);
  if (owner && accountZones[owner]) return safeTimeZone(accountZones[owner]);
  return DEFAULT_TIME_ZONE;
}

/** The common zones offered in the settings control. Any valid zone can still be stored. */
export const TIME_ZONE_OPTIONS = [
  { value: "America/New_York", label: "Eastern Time (America/New_York)" },
  { value: "America/Chicago", label: "Central Time (America/Chicago)" },
  { value: "America/Denver", label: "Mountain Time (America/Denver)" },
  { value: "America/Phoenix", label: "Arizona (America/Phoenix)" },
  { value: "America/Los_Angeles", label: "Pacific Time (America/Los_Angeles)" },
  { value: "America/Anchorage", label: "Alaska (America/Anchorage)" },
  { value: "Pacific/Honolulu", label: "Hawaii (Pacific/Honolulu)" },
  { value: "Europe/London", label: "London (Europe/London)" },
  { value: "Europe/Paris", label: "Paris (Europe/Paris)" },
  { value: "Africa/Lagos", label: "Lagos (Africa/Lagos)" },
  { value: "Asia/Tokyo", label: "Tokyo (Asia/Tokyo)" },
  { value: "Australia/Sydney", label: "Sydney (Australia/Sydney)" },
];