/**
 * timeZone.js — the one place that answers "what time is it where this happens?"
 *
 * Two independent configurations exist, and they answer different questions:
 *
 *   APPLICATION TIME — an account-level setting (UserSettings.user_time_zone). It governs
 *   the account holder's own standalone locations and their Away status. It defaults to
 *   Eastern Time and never overrides a World.
 *
 *   WORLD TIME — a per-World setting (LocationReference.time_zone). It governs every
 *   location inside that World: residences, workplaces, hotels, transport, everything.
 *   A visitor experiences the World's local time while they are there.
 *
 * Absolute instants stay absolute. A stored timestamp is a moment in time; these helpers
 * only interpret it in the applicable zone. Changing a zone therefore never changes how
 * much time has passed — it changes what the clock in that place reads.
 */

export const DEFAULT_TIME_ZONE = "America/New_York";

const isValidZone = (zone) => {
  if (!zone || typeof zone !== "string") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};

export const safeTimeZone = (zone) => (isValidZone(zone) ? zone : DEFAULT_TIME_ZONE);

/** The account's Application Time. */
export function applicationTimeZone(settings) {
  return safeTimeZone(settings?.user_time_zone);
}

/** A World's own time, when the location carries one. */
export function worldTimeZone(location) {
  return isValidZone(location?.time_zone) ? location.time_zone : null;
}

/**
 * The zone that governs a location: its World's own time when it belongs to one,
 * otherwise the owner's Application Time.
 */
export function timeZoneForLocation(location, settings) {
  return worldTimeZone(location) || applicationTimeZone(settings);
}

/** The same absolute instant, read as a local calendar date in this zone (YYYY-MM-DD). */
export function localDateKey(iso, timeZone = DEFAULT_TIME_ZONE) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  // en-CA gives YYYY-MM-DD, which sorts and compares as a plain string.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: safeTimeZone(timeZone),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

/** "Saturday, December 12, 2026" — the established full-date presentation. */
export function formatFullDate(iso, timeZone = DEFAULT_TIME_ZONE) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: safeTimeZone(timeZone),
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(d);
}

/** "6:23 PM" — the established message-time presentation. */
export function formatClockTime(iso, timeZone = DEFAULT_TIME_ZONE) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: safeTimeZone(timeZone),
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
}

/** The period of day in this zone, used for scene context. */
export function localTimeOfDay(iso, timeZone = DEFAULT_TIME_ZONE) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const hour = Number(new Intl.DateTimeFormat("en-US", {
    timeZone: safeTimeZone(timeZone),
    hour: "2-digit",
    hour12: false,
  }).format(d));
  if (hour < 5) return "late_night";
  if (hour < 9) return "early_morning";
  if (hour < 12) return "morning";
  if (hour < 14) return "midday";
  if (hour < 17) return "afternoon";
  if (hour < 21) return "evening";
  return "night";
}