/**
 * Check if a location is currently open based on its operating hours
 * @param {object} location - The location object with operating_hours
 * @returns {boolean} true if open, false if closed, null if no hours defined
 */
function toMinutesLH(timeStr) {
  if (!timeStr) return null;
  const [h, m] = timeStr.split(':').map(Number);
  return h * 60 + (m || 0);
}

function isInWindowLH(currentMinutes, openStr, closeStr) {
  const open = toMinutesLH(openStr);
  const close = toMinutesLH(closeStr);
  if (open == null || close == null) return false;
  if (open <= close) {
    // Normal window e.g. 09:00–17:00
    return currentMinutes >= open && currentMinutes <= close;
  }
  // Overnight window e.g. 12:00–02:00
  return currentMinutes >= open || currentMinutes <= close;
}

export function isLocationOpen(location, currentTime = new Date()) {
  if (!location?.operating_hours || location.operating_hours.length === 0) {
    return null; // No hours defined = assume always open
  }

  // CRITICAL: Always evaluate in Eastern Time (America/New_York), never raw UTC
  const nowET = new Date(currentTime.toLocaleString('en-US', { timeZone: 'America/New_York' }));
  const now = nowET;
  const dayOfWeek = now.getDay();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  const daySpecific = location.operating_hours.filter(h => h.day_of_week != null);
  const dayAgnostic = location.operating_hours.filter(h => h.day_of_week == null);

  const todayEntries = daySpecific.filter(h => h.day_of_week === dayOfWeek);

  if (todayEntries.length > 0) {
    // A day explicitly marked Closed is closed for the whole day.
    if (todayEntries.every(h => h.closed === true)) return false;
    return todayEntries.some(h => h.closed !== true && isInWindowLH(currentMinutes, h.open_time, h.close_time));
  }

  if (daySpecific.length > 0 && todayEntries.length === 0) {
    return false; // Hours for other days but not today = closed
  }

  // Day-agnostic entries apply every day
  if (dayAgnostic.length > 0) {
    if (dayAgnostic.every(h => h.closed === true)) return false;
    return dayAgnostic.some(h => h.closed !== true && isInWindowLH(currentMinutes, h.open_time, h.close_time));
  }

  return null;
}

/**
 * The hours that govern one specific space of a property.
 *
 * A workplace keeps its own hours when it has them; when it has none it follows the
 * property's existing hours. Nothing here writes anything — it only decides which
 * already-configured hours apply to the space a character is actually in.
 */
export function getSpaceOperatingHours(location, workplace) {
  // A workspace's hours are its own. The property being open never opens the workspace,
  // and the property's hours are never substituted for the workspace's own.
  if (workplace) return Array.isArray(workplace.operating_hours) ? workplace.operating_hours : [];
  return Array.isArray(location?.operating_hours) ? location.operating_hours : [];
}

/**
 * Is this specific space open right now?
 * Returns null when no hours are configured anywhere (existing "always open" meaning).
 */
export function isSpaceOpen(location, workplace, currentTime = new Date()) {
  const hours = getSpaceOperatingHours(location, workplace);
  if (hours.length === 0) return null;
  return isLocationOpen({ operating_hours: hours }, currentTime);
}

/**
 * Get a character's destination when a location they're at closes.
 * Priority: work location → school location → home
 * @param {object} character - The character object
 * @returns {string|null} locationId where character should go
 */
export function getCharacterRedirectLocation(character) {
  // Prefer scheduled work location if they have one
  if (character.current_work_location_id) {
    return character.current_work_location_id;
  }
  // Then try school
  if (character.current_school_location_id) {
    return character.current_school_location_id;
  }
  // Fall back to home
  return character.current_home_location_id || null;
}