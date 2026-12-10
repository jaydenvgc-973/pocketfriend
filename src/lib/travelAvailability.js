import { resolveCharacterLocation } from './locationResolutionEngine';
import { isCharacterAsleep } from './sleepUtils';
import { toDisplay12h } from './timeFormat';

/**
 * Returns availability info for a character for travel.
 * { available: boolean, reason: { iconType, message, color }, availableAt: string|null }
 */
// CANONICAL NPC types: these characters have no work/school schedules, only sleep blocks them.
// active_created_character goes through resolveCharacterLocation() — NOT this list.
const NPC_TYPES = ['npc_fictitious', 'npc_family_member', 'npc_regular', 'npc', 'family_npc', 'background', 'promoted_npc', 'npc_fictitious_person'];

export function getCharacterTravelAvailability(character, locationMap = {}) {
  if (!character) return { available: false, reason: { iconType: 'out', message: 'Unknown status', color: 'text-muted-foreground' }, availableAt: null };

  // JAIL/PRISON CONFINEMENT: hard block — confined characters cannot travel until released.
  // This mirrors how "at work" and "asleep" block travel — jail is a locked presence state.
  if (character.is_jailed === true) {
    const facilityName = character.incarceration_facility_name || 'a confinement facility';
    const releaseDate = character.jail_release_date
      ? new Date(character.jail_release_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
      : null;
    return {
      available: false,
      reason: { iconType: 'out', message: `${character.name} is incarcerated at ${facilityName} and cannot travel.`, color: 'text-red-400' },
      availableAt: releaseDate ? `Expected release: ${releaseDate}` : 'Not available until released',
    };
  }

  // HOUSE ARREST: confined to the assigned residence — the same hard block, through the
  // existing confinement flag rather than the jail flag.
  if (character.house_arrest_active === true) {
    const homeName = character.house_arrest_location_name
      || locationMap[character.house_arrest_location_id]?.name
      || 'their home';
    const endDate = character.house_arrest_end_date
      ? new Date(character.house_arrest_end_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
      : null;
    return {
      available: false,
      reason: { iconType: 'out', message: `${character.name} is under house arrest at ${homeName} and cannot travel.`, color: 'text-red-400' },
      availableAt: endDate ? `House arrest ends: ${endDate}` : 'Not available until the restriction ends',
    };
  }

  // NPCs (standalone or family-embedded) are always available for travel —
  // they have no jobs, school, or strict schedules to block them.
  // Only sleep can block an NPC.
  //
  // SINGLE TRUTH SOURCE: resolved_presence_status in DB is authoritative — same source
  // used by Home, Text, and Chat pages. isCharacterAsleep() is a secondary schedule-window
  // check only used when DB status is NOT sleeping (stale/missing case).
  if (NPC_TYPES.includes(character.character_type)) {
    // NPCs are ONLY blocked by an explicit DB sleeping/napping status.
    // They must NEVER be blocked by schedule-derived sleep windows, sleep debt,
    // or recovery nap logic — those are biological systems for active_created_character only.
    // isCharacterAsleep() must NOT be called for NPCs because it applies sleep debt
    // and nap window logic that corrupts NPC availability display.
    const dbStatus = character.resolved_presence_status;
    const isSleepingByDB = dbStatus === 'sleeping' || dbStatus === 'napping';

    if (isSleepingByDB) {
      const wakeTime = character.wake_up_time || '07:00';
      return {
        available: false,
        reason: { iconType: 'sleep', message: `${character.name} is asleep right now and unavailable`, color: 'text-blue-300' },
        availableAt: `May be free after ${toDisplay12h(wakeTime)}`,
      };
    }
    // A Regular NPC holds a real job like anyone else. When the presence engine has them
    // on shift, the same Busy rule applies — whether their workplace stands alone or sits
    // inside a larger property changes nothing.
    const npcResolved = resolveCharacterLocation(character, locationMap);
    if (npcResolved.resolved_presence_status === 'at_work') {
      const workEnd = resolveWorkEnd(character, locationMap);
      return {
        available: false,
        isBusy: true,
        reason: `${character.name} is at work${workEnd ? ` until ${toDisplay12h(workEnd)}` : ''}`,
        availableAt: workEnd ? `May be free after ${toDisplay12h(workEnd)}` : null,
      };
    }
    return { available: true, reason: null, availableAt: null };
  }

  // Use location resolution engine to determine current state
  const resolved = resolveCharacterLocation(character, locationMap);
  const locationObj = locationMap[resolved.resolved_current_location_id];
  // CANONICAL sleep detection: cover all sleep source_reasons + status fields
  const SLEEP_SOURCES = new Set([
    'home_sleeping', 'sleep_location_correction', 'adaptive_sleep_location_lock',
    'pass_out_recovery',
  ]);
  const isSleeping = resolved.resolved_presence_status === 'sleeping' ||
    resolved.resolved_presence_status === 'napping' ||
    SLEEP_SOURCES.has(resolved.resolved_source_reason);
  const isPraying = resolved.resolved_source_reason === 'praying_at_home';
  const category = locationObj?.category || 'generic';
  
  // Determine travel blockage based on resolved state.
  // The resolved PRESENCE STATUS is the authority — never one exact source-reason string.
  // A shift locked by the work authority, a shift at a workplace inside a larger property,
  // and a plain scheduled shift all resolve to at_work and all mean the same thing: Busy.
  const resolvedStatus = resolved.resolved_presence_status;
  let iconType = 'calm';
  if (isSleeping) iconType = 'sleep';
  else if (resolvedStatus === 'at_work') iconType = 'work';
  else if (resolvedStatus === 'at_school') iconType = 'school';
  else if (isPraying) iconType = 'prayer';
  else if (resolvedStatus === 'hospitalized' || category === 'medical') iconType = 'hospital';

  if (iconType === 'sleep') {
    const wakeTime = character.wake_up_time || '07:00';
    return {
      available: false,
      reason: { iconType: 'sleep', message: `${character.name} is asleep right now and can't join.`, color: 'text-blue-300' },
      availableAt: `May be free after ${toDisplay12h(wakeTime)}`,
    };
  }

  if (iconType === 'work') {
    // Only block if the character actually has a defined job
    const hasJob = character?.work_details?.job_title || character?.occupation_location_id;
    if (!hasJob) return { available: true, reason: null, availableAt: null };

    const workEnd = resolveWorkEnd(character, locationMap);

    return {
      available: false,
      isBusy: true,
      reason: `${character.name} is at work${workEnd ? ` until ${toDisplay12h(workEnd)}` : ''}`,
      availableAt: workEnd ? `May be free after ${toDisplay12h(workEnd)}` : null,
    };
  }

  if (iconType === 'school') {
    return {
      available: false,
      isBusy: true,
      reason: `${character.name} is at school right now`,
      availableAt: null,
    };
  }

  if (iconType === 'hospital') {
    return {
      available: false,
      isBusy: true,
      reason: `${character.name} is at the hospital right now`,
      availableAt: null,
    };
  }

  if (iconType === 'prayer') {
    return {
      available: false,
      isBusy: true,
      reason: `${character.name} is praying right now`,
      availableAt: 'Should be free soon',
    };
  }

  return { available: true, reason: null, availableAt: null };
}

/**
 * The end of the shift a working character is on.
 * The location's own worker_shifts entry is the authority; the character-level
 * work_end_time is only the fallback when no shift record exists. Same source the
 * existing work enforcement reads, so the "until" shown is the real shift end.
 */
function resolveWorkEnd(character, locationMap = {}) {
  // Only a shift that actually applies TODAY has an ending time. A job's ordinary end
  // time is never shown on a day the job records no shift for — that would present a
  // nonexistent shift as a real obligation. No working day recorded means no end time.
  const today = new Date(
    new Date().toLocaleString('en-US', { timeZone: 'America/New_York' })
  ).getDay();
  const appliesToday = (days) => Array.isArray(days) && days.includes(today);

  const jobLocIds = [
    character.occupation_location_id,
    ...(character.additional_occupation_locations || []).map((e) => e?.location_id).filter(Boolean),
  ].filter(Boolean);
  for (const locId of jobLocIds) {
    const shift = locationMap[locId]?.worker_shifts?.[character.id];
    if (shift?.end && appliesToday(shift.days)) return shift.end;
  }
  // A job entry's own recorded hours, for a workplace with no shift record of its own.
  for (const entry of character.additional_occupation_locations || []) {
    const end = entry?.shift_end || entry?.work_end_time;
    if (end && appliesToday(entry?.work_days)) return end;
  }
  return appliesToday(character.work_days) ? (character.work_end_time || null) : null;
}

/**
 * Returns true if a character is currently at home.
 * SINGLE SOURCE OF TRUTH: reads resolved_presence_status directly from DB.
 * This matches what every other UI surface (Home card, Travel popup) reads.
 */
export function isCharacterHome(character, locationMap = {}) {
  // Use the authoritative DB field first — avoids drift between recomputed and stored state
  // NOTE: 'traveling' is NOT a home state — but it is also NOT a blocker in the new system.
  const status = character.resolved_presence_status;
  if (status === 'home' || status === 'sleeping' || status === 'napping'
    || status === 'resting' || status === 'temporary_housing') return true;
  // A presence that names another place is never home. Inside a World every internal space
  // — the residence, a business, a restaurant, a rooftop — shares the World's own location
  // id, so the id alone can never answer this question. A person on shift in their own
  // World is at work, not standing in their apartment.
  if (status) return false;
  // Fallback for a record that carries no presence at all: check the resolved location.
  const homeId = character.current_home_location_id || character.home_location_id;
  if (!homeId) return false;
  return character.resolved_current_location_id === homeId;
}