// ═══════════════════════════════════════════════════════════════════════════
// PRESENCE GUARDS — the invariants every commit must satisfy
// ═══════════════════════════════════════════════════════════════════════════

import { occupiesLivingSpaceAt } from './sleepResolution.ts';

/**
 * VACATION AUTHORITY — THE PERMANENT RESIDENCE IS NEVER PRESENCE.
 *
 * While Vacation Mode is ON with a designated Vacation Home, the permanent residence is
 * not an authorized place for the character to be. The designation is the user's own
 * authority. Any state that would commit the permanent residence — a stored state left by
 * an earlier run, a shared-location lookup that came back incomplete, or an automation
 * resolving "home" from the profile address — is redirected to the Vacation Home instead.
 *
 * This is an invariant, not a fallback chain: it does not guess, it does not move the
 * character anywhere new, and it changes nothing while Vacation Mode is OFF or when the
 * residence is explicitly part of the authorized vacation set.
 */
export function applyVacationResidenceAuthority(character, resolved, locationMap) {
  if (!resolved || character.vacation_mode !== true) return resolved;
  const vacHomeId = character.vacation_home_location_id;
  if (!vacHomeId) return resolved;
  const permanentIds = [character.current_home_location_id, character.home_location_id].filter(Boolean);
  if (permanentIds.length === 0) return resolved;
  const authorized = Array.isArray(character.vacation_location_ids) ? character.vacation_location_ids : [];
  if (permanentIds.some((id) => authorized.includes(id))) return resolved;

  const locId = resolved.resolved_current_location_id || null;
  const isHomeLike = !locId || permanentIds.includes(locId) || resolved.resolved_presence_status === 'home';
  if (!isHomeLike) return resolved;
  if (locId === vacHomeId) return resolved;

  const vacHome = locationMap?.[vacHomeId] || null;
  return {
    ...resolved,
    resolved_current_location_id: vacHomeId,
    resolved_current_location_name: vacHome?.name || 'Vacation Home',
    resolved_location_type: 'home',
    resolved_presence_status: resolved.resolved_presence_status || 'home',
    resolved_source_reason: 'vacation_home_base',
  };
}

export function validateTransition(character, canonicalFields, locationMap) {
  // Rule: character cannot be omnipresent (in multiple locations)
  // Rule: no invalid travel state
  // Rule: sleeping cannot be committed at a workplace
  if (canonicalFields.resolved_presence_status === 'sleeping' ||
      canonicalFields.resolved_presence_status === 'napping') {
    const locId = canonicalFields.resolved_current_location_id;
    if (locId && character.occupation_location_id === locId) {
      // A workplace is not a place to sleep — unless it is also where this person lives.
      // A property can be both at once, and a shared location id cannot say which part of it
      // someone is in. What distinguishes them is their own accommodation: a resident sleeping
      // in their own unit is home, while a workspace — or an employee who does not live here —
      // is work. Their own residence stays theirs to sleep in; the workspace stays unavailable.
      const ownResidenceIds = [character.current_home_location_id, character.home_location_id].filter(Boolean);
      const inWorkspace = String(character.presence_space_id || '').startsWith('workspace:');
      const livesHere = ownResidenceIds.includes(locId) ||
        occupiesLivingSpaceAt(locationMap?.[locId], character);
      if (!livesHere || inWorkspace) {
        return { valid: false, reason: 'sleep_cannot_commit_at_workplace' };
      }
    }
  }
  return { valid: true };
}