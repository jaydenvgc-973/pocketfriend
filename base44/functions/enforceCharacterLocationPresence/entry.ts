// ═══════════════════════════════════════════════════════════════════════════
// SOLE CANONICAL WRITER — One Truth Authority
// ═══════════════════════════════════════════════════════════════════════════
// Every caller sends its requested transition here. This function loads the complete
// state, resolves it, commits ONE coherent Character.update() containing only canonical
// fields, and returns the exact disposition and committed result. Callers write their
// downstream records only after a successfully committed result, built from that result.

import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';
import { resolveAssignedSleepZone, resolveAssignedWorkZone } from './zoneAssignments.ts';
import { emitObligatedTransitionNarrative } from './transitionNarrative.ts';
import { applyVacationResidenceAuthority, validateTransition } from './presenceGuards.ts';
import { loadCommittedPresenceLocations, resolveInternalSpaceVisit } from './presenceSpaceAuthority.ts';
import { commitCourtAttendance } from './courtAttendance.ts';
import { resolveInternalResidenceCommit } from './residenceMove.ts';
import { releaseFormerPatientRoom } from './releasePatientRoom.ts';
import { resolveNoHomeFallback } from './noHomeFallback.ts';
import { hasVerifiedSchoolEnrollment, isCharacterOnSchoolSchedule } from './schoolAuthority.ts';
// Story Event participation is provisional: an ended event restores the admission.
import { restoreHospitalizationAfterStoryEvent } from './storyEventHospitalization.ts';
// Sleep eligibility and the sleep/return-home target (Vacation Home, temporary housing, home,
// Unhoused Living Space) live in sleepResolution.ts — the same rules, unchanged.
import { isInOwnLivingSpace, isUnhousedLivingSpace, isValidSleepLocation, isValidSleepLocationForCharacter, occupiesLivingSpaceAt, ownLivingSpaceOf, resolveDischargeResidenceId, resolveValidSleepLocationId } from './sleepResolution.ts';
// THE SHIFT RULE and the rabbit-hole job running right now live in rabbitHoleShift.ts.
import { isOnShiftNow, findActiveRabbitHoleWorkShift as _findActiveRabbitHoleWorkShift } from './rabbitHoleShift.ts';
// MANDATORY COURT APPEARANCE — THE SUMMONS IS THE AUTHORIZATION. Lives in ./courtAttendance.ts.
// SHIFT EVALUATION — isOnShiftNow and the active rabbit-hole job — lives in rabbitHoleShift.ts.

// The character-level schedule (their own established shift fields) — same day rule and
// the same overnight rule as every other schedule source.
function isCharacterOnWorkSchedule(character, etTime) {
  if (!character?.work_start_time || !character?.work_end_time) return false;
  return isOnShiftNow({
    start: character.work_start_time,
    end: character.work_end_time,
    days: Array.isArray(character.work_days) && character.work_days.length > 0 ? character.work_days : null,
  }, etTime);
}

// ═════════════════════════════════════════════════════════════════════════════
// HOSPITAL STABILIZATION — one-time amounts applied at admission commit.
// Repurposed from the former recurring RATES.hospitalized. Applied exactly
// once when the authoritative hospitalization transition is committed (new
// admission only — not the reconciliation path for already-hospitalized chars).
// Continued recovery while hospitalized is handled by simulateActiveCharacterNeeds
// through existing activity effects, NOT by reapplying these values.
// ═════════════════════════════════════════════════════════════════════════════
const HOSPITAL_STABILIZATION = { hunger: 8, energy: 5, social: 1, health: 5, mental: 1, hygiene: 4, comfort: 2 };
const _clampNeed = (v) => Math.max(0, Math.min(100, v));

// ── HELPERS (aligned with src/lib/locationResolutionEngine.js) ────────────────

// Shift evaluation lives in ./workShift.ts — one day rule and one overnight rule
// for every schedule source in this authority.

// ── EMPLOYER WORKSPACE INSIDE A PROPERTY ────────────────────────────────────
// A business can operate inside a larger property (Agency (NJ) inside Gateway
// House). The employer is the property's workplaces[] entry that already claims
// this character — the same link buildEmploymentIdentityBlock reads. The
// property is only the building it operates inside; the property's availability
// never overrides that business's own closing time.
function resolveEmployerWorkplace(character, loc) {
  const workplaces = Array.isArray(loc?.workplaces) ? loc.workplaces : [];
  if (workplaces.length === 0) return null;
  return workplaces.find((w) => (w?.worker_character_ids || []).includes(character.id)) || null;
}

// A business that configured its own operating hours governs access to itself.
// A day with no configured hours is a closed day for that business. A business
// with no configured hours at all is not gated here (existing behavior).
function isWorkplaceOpenNow(workplace, etTime) {
  const hours = Array.isArray(workplace?.operating_hours) ? workplace.operating_hours : [];
  if (hours.length === 0) return true;
  const dow = etTime.getDay();
  const nowMin = etTime.getHours() * 60 + etTime.getMinutes();
  const forDay = hours.filter((h) => h.day_of_week === dow);
  if (forDay.length === 0) return false;
  return forDay.some((h) => {
    const [sh, sm] = String(h.open_time || '').split(':').map(Number);
    const [eh, em] = String(h.close_time || '').split(':').map(Number);
    if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) return false;
    const s = sh * 60 + sm;
    const e = eh * 60 + em;
    return e < s ? (nowMin >= s || nowMin < e) : (nowMin >= s && nowMin < e);
  });
}

// ── USER PLACEMENT PRECEDENCE ───────────────────────────────────────────────
// A completed user placement (teleport, travel, confirmed commitment) is newer
// authority than a schedule recompute. This recompute reports committed reality;
// it must never manufacture a work state over a placement the user already made.
const USER_PLACEMENT_REASONS = [
  'user_teleport',
  'user_teleport_rabbit_hole',
  'user_travel',
  'user_confirmed_commitment',
  'scheduled_user_confirmed_relocation',
];
function userPlacementAfter(character, atMs) {
  if (!USER_PLACEMENT_REASONS.includes(character.resolved_source_reason)) return false;
  const ts = character.resolved_last_updated_at ? new Date(character.resolved_last_updated_at).getTime() : NaN;
  return Number.isFinite(ts) && Number.isFinite(atMs) && ts >= atMs;
}


// ── RABBIT HOLE WORK SHIFT DETECTION ─────────────────────────────────────────
// Returns the workplace name if the character has an active rabbit hole work
// shift right now (authoritative Eastern Time), or null if no rabbit hole
// shift is active. Used by the Rabbit Hole preservation branch to ensure an
// active work shift is never short-circuited by a stale preserved presence.
//
// This uses the SAME isOnShiftNow determination used for a normal linked
// workplace — no LocationReference is required merely because the workplace
// is off-screen. The callout guard matches the work schedule block above.
// IS THIS PERSON ON SHIFT AT THIS PLACE RIGHT NOW? The workplace's own worker_shifts entry
// for them first, then the character-level schedule for the primary job. Used to tell "working
// in this property" apart from "at home in this property" when one building is both.
function isOnShiftAtThisPlace(character, locationMap, locationId, etTime) {
  if (!character || !locationId) return false;
  const shift = locationMap?.[locationId]?.worker_shifts?.[character.id];
  if (shift?.start && shift?.end) return isOnShiftNow(shift, etTime, character.work_days);
  if (character.occupation_location_id === locationId &&
      character.work_start_time && character.work_end_time) {
    return isOnShiftNow({
      start: character.work_start_time,
      end: character.work_end_time,
      days: character.work_days,
    }, etTime);
  }
  return false;
}

// School enrollment and class-hour authority live in schoolAuthority.ts, imported above.

// Sleep-eligibility (isValidSleepLocation) and the sleep/return-home target
// (resolveValidSleepLocationId) live in sleepResolution.ts, imported above.



// ── ACTIVE STORY EVENT VENUE AUTHORITY ──────────────────────────────────────
// During a Story Event's active time window, the assigned venue is the
// participating character's authoritative current location. This helper
// fetches active Story Events for the character and returns the venue info.
// Returns null when no Story Event is active for this character.
// Temporal test: start_time <= now <= end_time (Eastern Time). Status is NOT
// used as the temporal test — a 'complete' status alone does not activate the
// venue; the configured start/end window does.
async function findActiveStoryEventVenue(base44, characterId, etTime) {
  try {
    // Story Event times are stored in Eastern Time (America/New_York).
    // Compute the ET timezone offset dynamically (handles DST: EDT=-04:00, EST=-05:00).
    const now = new Date();
    const etMs = new Date(now.toLocaleString('en-US', { timeZone: 'America/New_York' })).getTime();
    const etOffsetMin = Math.round((etMs - now.getTime()) / 60000);
    const etOffsetStr = `${etOffsetMin >= 0 ? '+' : '-'}${String(Math.floor(Math.abs(etOffsetMin)/60)).padStart(2,'0')}:${String(Math.abs(etOffsetMin)%60).padStart(2,'0')}`;
    const nowMs = now.getTime();

    // Fetch recent StoryEvents and filter for active ones with this character as participant/focus.
    // Only active_created_character participates in Story Events.
    const seEvents = await base44.asServiceRole.entities.StoryEvent.filter({}, '-created_date', 30).catch(() => []);
    for (const e of seEvents || []) {
      const pIds = Array.isArray(e.participant_character_ids) ? e.participant_character_ids : [];
      const fIds = Array.isArray(e.focus_character_ids) ? e.focus_character_ids : [];
      if (!pIds.includes(characterId) && !fIds.includes(characterId)) continue;
      const d = e.event_date;
      if (!d) continue;
      // Parse start/end times as Eastern Time by appending the ET offset
      const s = new Date(`${d}T${e.start_time || '00:00'}:00${etOffsetStr}`).getTime();
      if (isNaN(s) || nowMs < s) continue; // Not started yet
      // ENDED-EVENT GUARD: an event whose end time — or, when it has none, whose
      // event day — has already passed is NOT the current venue. Without this a
      // Story Event with no end time stayed active forever and re-committed its
      // venue over every user-initiated move, reversing completed teleportation.
      const _endClock = e.end_time ? `${e.end_time}:00` : '23:59:59';
      const _endedMs = new Date(`${d}T${_endClock}${etOffsetStr}`).getTime();
      if (!isNaN(_endedMs) && nowMs > _endedMs) continue; // Already ended
      if (e.end_time) {
        const en = new Date(`${d}T${e.end_time}:00${etOffsetStr}`).getTime();
        if (!isNaN(en) && nowMs > en) continue; // Already ended
      }
      // Compute activeUntil — the event's end time as an ISO datetime.
      // The frontend guard uses this to determine if the committed Story Event
      // venue is still temporally active. Stale venues (past activeUntil) are
      // not preserved — the resolver falls through to normal resolution.
      let _activeUntil = null;
      if (e.end_time) {
        const _enMs = new Date(`${d}T${e.end_time}:00${etOffsetStr}`).getTime();
        if (!isNaN(_enMs)) _activeUntil = new Date(_enMs).toISOString();
      } else {
        // No end_time — all-day event: active until end of the event day (ET)
        const _eodMs = new Date(`${d}T23:59:59${etOffsetStr}`).getTime();
        if (!isNaN(_eodMs)) _activeUntil = new Date(_eodMs).toISOString();
      }
      // Active Story Event with this character — return venue info
      if (e.is_rabbit_hole && e.rabbit_hole_venue_name) {
        return { isRabbitHole: true, venueName: e.rabbit_hole_venue_name, activeUntil: _activeUntil };
      } else if (e.venue_id) {
        return { isRabbitHole: false, venueId: e.venue_id, venueName: e.venue_name, activeUntil: _activeUntil };
      }
      // No venue assigned — skip this event
      continue;
    }
    return null;
  } catch (err) {
    console.warn(`[enforceCharacterLocationPresence] Story Event venue check failed (non-blocking): ${err.message}`);
    return null;
  }
}

/**
 * Evaluate a requested transition against the complete current state.
 * Returns a disposition and the canonical fields to commit.
 *
 * This is the RESOLVER — it does NOT rediscover what the caller intended.
 * It evaluates the requested transition against the current state and
 * determines: accepted, modified, redirected, deferred, rejected, or no_change.
 */
/**
 * A HOME that is an institution makes its resident that institution's person. A jail or
 * prison HOME is incarceration; a hospital HOME is a patient stay. The authoritative HOME
 * assignment is enough on its own — the circumstance fields do not have to be written
 * first — and nothing here invents a conviction, a sentence or a medical record.
 */
function institutionalHomeState(character, locationMap) {
  const homeId = character.current_home_location_id;
  if (!homeId) return null;
  const loc = locationMap[homeId];
  if (!loc) return null;
  const subtypes = Array.isArray(loc.subtype) ? loc.subtype : [loc.subtype].filter(Boolean);
  if (loc.category === 'jail_prison' || loc.is_confinement_facility === true) {
    return {
      locationId: loc.id,
      locationName: loc.name,
      locationType: 'incarcerated',
      presence: 'incarcerated',
      source: 'institutional_home',
    };
  }
  if (loc.category === 'medical' || loc.generic_type === 'hospital'
      || subtypes.some((s) => /hospital/i.test(String(s)))) {
    return {
      locationId: loc.id,
      locationName: loc.name,
      locationType: 'medical',
      presence: 'hospitalized',
      source: 'institutional_home_patient',
    };
  }
  return null;
}

function evaluateRequestedTransition(character, locationMap, requested, etTime, activeStoryEventVenue = null, locationLoadFailed = false) {
  const currentStatus = character.resolved_presence_status || '';
  const currentLocId = character.resolved_current_location_id || '';
  const requestedStatus = requested.requested_presence_status || null;
  const requestedLocId = requested.requested_location_id || null;

  // A MANDATORY COURT APPEARANCE is a legal obligation, not ordinary travel. The court
  // summons is the authorization for every required participant's presence at the
  // courthouse, so the ordinary travel and movement gates below (custody, house arrest,
  // hospitalization, institutional home) do not govern it. Only the resolved location is
  // committed; no legal status, sentence or treatment field is ever changed by appearing,
  // and the existing locks resume as soon as the event ends and the character is
  // recomputed from their own record.
  const _isCourtAppearance = requested.requested_authority === 'GovernmentVenueAttendance';

  // ── ENDED PARTICIPATION — THE ADMISSION IS RESTORED FIRST ──────────────────
  // Participation ended; the admission never did. Applies to a Story Event and to a court
  // appearance alike, and runs ahead of every movement gate — including the court one — so no
  // later transition is judged against a Visiting state that participation alone produced.
  const _restoredAdmission = restoreHospitalizationAfterStoryEvent(character, locationMap, activeStoryEventVenue);
  if (_restoredAdmission) return _restoredAdmission;

  // ── ACTIVE STORY EVENT VENUE AUTHORITY ──────────────────────────────────────
  // During a Story Event's active window the assigned venue is the participant's
  // authoritative location, ahead of incarceration, hospitalization, sleep, work,
  // school and home. New medical emergencies and lock-release requests bypass it.
  if (activeStoryEventVenue && requestedStatus !== 'hospitalized' && !requested.requested_lock_release) {
    if (activeStoryEventVenue.isRabbitHole) {
      return {
        disposition: 'accepted',
        canonicalFields: {
          resolved_current_location_id: 'rabbit_hole',
          resolved_current_location_name: activeStoryEventVenue.venueName,
          resolved_location_type: 'rabbit_hole',
          resolved_presence_status: 'visiting',
          resolved_source_reason: 'story_event_venue',
          resolved_last_updated_at: new Date().toISOString(),
          story_event_venue_until: activeStoryEventVenue.activeUntil || null,
        },
        committed_result: {
          resolved_current_location_id: 'rabbit_hole',
          resolved_current_location_name: activeStoryEventVenue.venueName,
          resolved_location_type: 'rabbit_hole',
          resolved_presence_status: 'visiting',
          resolved_source_reason: 'story_event_venue',
        },
      };
    } else {
      const _seVenueLoc = locationMap[activeStoryEventVenue.venueId];
      const _seVenueName = _seVenueLoc?.name || activeStoryEventVenue.venueName || 'Story Event Venue';
      return {
        disposition: 'accepted',
        canonicalFields: {
          resolved_current_location_id: activeStoryEventVenue.venueId,
          resolved_current_location_name: _seVenueName,
          resolved_location_type: 'visit',
          resolved_presence_status: 'visiting',
          resolved_source_reason: 'story_event_venue',
          resolved_last_updated_at: new Date().toISOString(),
          story_event_venue_until: activeStoryEventVenue.activeUntil || null,
        },
        committed_result: {
          resolved_current_location_id: activeStoryEventVenue.venueId,
          resolved_current_location_name: _seVenueName,
          resolved_location_type: 'visit',
          resolved_presence_status: 'visiting',
          resolved_source_reason: 'story_event_venue',
        },
      };
    }
  }

  // ── NO TRANSITION REQUESTED — recompute location truth (legacy path) ────────
  // Only fall through to legacy recompute when NO request field is present at all.
  // Special request flags (requested_work_end, requested_lock_release, requested_relocation)
  // carry no requestedStatus/requestedLocId and must NOT be swallowed by this guard.
  const hasAnyRequest =
    !!requestedStatus ||
    !!requestedLocId ||
    requested.requested_work_end === true ||
    requested.requested_lock_release === true ||
    requested.requested_relocation === true;
  if (!hasAnyRequest) {
    return evaluateLegacyRecompute(character, locationMap, etTime, activeStoryEventVenue);
  }

  // ── INCARCERATION / HOUSE ARREST — absolute hard lock ──────────────────────
  // A court appearance is the one authorized exception: custody is unchanged, only the
  // person's location for the proceeding is.
  if (character.is_jailed === true && !_isCourtAppearance) {
    const facilityId = character.incarceration_facility_id || null;
    const facilityLoc = facilityId ? locationMap[facilityId] : null;
    const facilityName = facilityLoc?.name || character.incarceration_facility_name || 'Correctional Facility';
    if (currentStatus === 'incarcerated' && currentLocId === (facilityId || currentLocId)) {
      return { disposition: 'no_change', canonicalFields: {} };
    }
    return {
      disposition: 'accepted',
      canonicalFields: {
        resolved_current_location_id: facilityId || currentLocId || null,
        resolved_current_location_name: facilityName,
        resolved_location_type: 'incarcerated',
        resolved_presence_status: 'incarcerated',
        resolved_source_reason: 'incarceration_confinement_lock',
        resolved_last_updated_at: new Date().toISOString(),
      },
      committed_result: {
        resolved_current_location_id: facilityId || currentLocId || null,
        resolved_current_location_name: facilityName,
        resolved_location_type: 'incarcerated',
        resolved_presence_status: 'incarcerated',
        resolved_source_reason: 'incarceration_confinement_lock',
      },
    };
  }

  // ── INSTITUTIONAL HOME — jail/prison (inmate) or hospital (patient) ─────────
  // Living at the institution IS being there. The authoritative HOME assignment is
  // enough on its own; the circumstance fields do not have to be written first, and
  // nothing here invents a conviction or a medical record.
  const homeState = institutionalHomeState(character, locationMap);
  if (homeState && !_isCourtAppearance) {
    if (currentStatus === homeState.presence && currentLocId === homeState.locationId) {
      return { disposition: 'no_change', canonicalFields: {} };
    }
    return {
      disposition: 'accepted',
      canonicalFields: {
        resolved_current_location_id: homeState.locationId,
        resolved_current_location_name: homeState.locationName,
        resolved_location_type: homeState.locationType,
        resolved_presence_status: homeState.presence,
        resolved_source_reason: homeState.source,
        resolved_last_updated_at: new Date().toISOString(),
      },
      committed_result: {
        resolved_current_location_id: homeState.locationId,
        resolved_current_location_name: homeState.locationName,
        resolved_location_type: homeState.locationType,
        resolved_presence_status: homeState.presence,
        resolved_source_reason: homeState.source,
      },
    };
  }

  if (character.house_arrest_active === true && !_isCourtAppearance) {
    const haLocId = character.house_arrest_location_id || character.current_home_location_id || null;
    const haLoc = haLocId ? locationMap[haLocId] : null;
    const haName = haLoc?.name || 'Residence (House Arrest)';
    if (currentStatus === 'house_arrest' && currentLocId === (haLocId || currentLocId)) {
      return { disposition: 'no_change', canonicalFields: {} };
    }
    return {
      disposition: 'accepted',
      canonicalFields: {
        resolved_current_location_id: haLocId || currentLocId || null,
        resolved_current_location_name: haName,
        resolved_location_type: 'house_arrest',
        resolved_presence_status: 'house_arrest',
        resolved_source_reason: 'house_arrest_confinement_lock',
        resolved_last_updated_at: new Date().toISOString(),
      },
      committed_result: {
        resolved_current_location_id: haLocId || currentLocId || null,
        resolved_current_location_name: haName,
        resolved_location_type: 'house_arrest',
        resolved_presence_status: 'house_arrest',
        resolved_source_reason: 'house_arrest_confinement_lock',
      },
    };
  }

  // ── HOSPITALIZED — discharge gate (movement lock until recovery) ──────────
  // The only exit is 'home' (discharge), and only when every canonical life need
  // meets the 85 discharge threshold. Work, school and visiting are blocked outright.
  // A court appearance is authorized presence: the person attends and returns unchanged.
  if (!_isCourtAppearance && currentStatus === 'hospitalized' && requestedStatus && requestedStatus !== 'hospitalized') {
    if (requestedStatus !== 'home') {
      return {
        disposition: 'rejected',
        reason: 'hospitalized_movement_blocked',
        canonicalFields: {},
      };
    }
    const _DISCHARGE_THRESHOLD = 85;
    const _needsReady = [
      character.hunger_value ?? 70,
      character.energy_value ?? 75,
      character.social_value ?? 65,
      character.health_value ?? 80,
      character.mental_value ?? 70,
      character.hygiene_value ?? 75,
      character.comfort_value ?? 70,
    ].every(v => v >= _DISCHARGE_THRESHOLD);
    if (!_needsReady) {
      return {
        disposition: 'rejected',
        reason: 'hospitalized_discharge_not_ready',
        canonicalFields: {},
      };
    }
    // A DISCHARGE NEEDS SOMEWHERE TO GO. Recovery alone does not send anyone home; without a
    // resolved residence there is nowhere to be discharged to, and accepting it committed
    // "home" while the character still stood in the hospital. The stay, the patient room and
    // the care continue until a real residence resolves.
    // The destination is resolved as an ARRIVAL (resolveDischargeResidenceId), not as a
    // presence: the patient is in a bed, and requiring them to already be standing inside
    // their own room refused every discharge into a property holding residences — the
    // resolution then fell back to the hospital itself and the stay could never end.
    const _dischargeHomeId = resolveDischargeResidenceId(character, locationMap);
    const _dischargeHome = _dischargeHomeId ? locationMap[_dischargeHomeId] : null;
    if (!_dischargeHome || String(_dischargeHome.category || '').toLowerCase() === 'medical' || _dischargeHomeId === currentLocId) {
      return { disposition: 'rejected', reason: 'hospitalized_discharge_no_valid_residence', canonicalFields: {} };
    }
    // A DISCHARGE INTO A PROPERTY IS AN ARRIVAL AT THE RESIDENCE INSIDE IT. When the
    // destination holds its own residences, the accommodation that property already assigns
    // this person is the space the discharge arrives in, committed with the movement itself —
    // so a patient is never released to stand in the building's hallway. Nothing is assigned
    // or invented here: only an occupancy their own record already establishes is named.
    const _dischargeResidence = ownLivingSpaceOf(_dischargeHome, character);
    if (_dischargeResidence?.space_id) {
      requested.requested_space_id = _dischargeResidence.space_id;
      requested.requested_space_name = _dischargeResidence.space_name || null;
    }
  }

  // ── SLEEP REQUESTED AT WORK — movement first, sleep after arrival ──────────
  // The character may never be canonically sleeping while at the workplace.
  // If sleeping is requested and the current location is a work location,
  // resolve as movement to the valid sleep location first. Sleeping is deferred
  // until the character arrives at the valid sleep location.
  if (requestedStatus === 'sleeping' || requestedStatus === 'napping') {
    const isCurrentlyAtWork = currentStatus === 'at_work' ||
      (currentLocId && character.occupation_location_id && currentLocId === character.occupation_location_id) ||
      (Array.isArray(character.additional_occupation_locations) &&
        character.additional_occupation_locations.some(loc => loc.location_id === currentLocId));

    // ── LIVING AND WORKING IN THE SAME PROPERTY ARE DIFFERENT CIRCUMSTANCES ─────
    // A shared parent location id says nothing about which part of a property someone is in.
    // The space they actually occupy does: a business's 'workspace:<id>' is their workplace,
    // while their own residential unit is their home — even when both sit inside one building.
    // Sleeping is therefore refused only when they are genuinely working: at a workplace that
    // is not where they live, or inside a workspace of a property they also live in while their
    // shift is running. Their own living space stays theirs to sleep in, and the work obligation
    // itself is enforced separately, so a shift never becomes a reason they can never rest.
    const _ownResidenceIds = [character.current_home_location_id, character.home_location_id].filter(Boolean);
    const _occupiedSpaceId = String(character.presence_space_id || '');
    const _inWorkspaceSpace = _occupiedSpaceId.startsWith('workspace:');
    const _atOwnResidence = !!currentLocId && (
      _ownResidenceIds.includes(currentLocId) ||
      occupiesLivingSpaceAt(locationMap[currentLocId], character)
    );
    const _workingHere = isCurrentlyAtWork && (
      !_atOwnResidence ||
      (_inWorkspaceSpace && isOnShiftAtThisPlace(character, locationMap, currentLocId, etTime))
    );
    if (_workingHere) {
      // ── A RUNNING SHIFT IS AN OBLIGATION, NOT A PLACE ─────────────────────────
      // A sleep request never authorizes abandoning an active shift. The character is
      // genuinely working, so the request is refused and no movement is performed on their
      // behalf. The obligation is enforced, not dismissed to make a sleep request succeed.
      if (_inWorkspaceSpace && isOnShiftAtThisPlace(character, locationMap, currentLocId, etTime)) {
        return {
          disposition: 'deferred',
          canonicalFields: {},
          reason: 'sleep_requested_during_active_shift',
        };
      }
      // Cannot sleep at work — redirect to movement home first
      const sleepHomeId = resolveValidSleepLocationId(character, locationMap);
      if (sleepHomeId && sleepHomeId !== currentLocId) {
        const sleepHomeLoc = locationMap[sleepHomeId];
        return {
          disposition: 'redirected',
          canonicalFields: {
            resolved_current_location_id: sleepHomeId,
            resolved_current_location_name: sleepHomeLoc?.name || 'Home',
            resolved_location_type: 'home',
            resolved_presence_status: 'home',
            resolved_source_reason: requested.requested_source_reason || 'sleep_redirect_from_work',
            resolved_last_updated_at: new Date().toISOString(),
            // Clear any work stay-lock so the sleep request can be resubmitted
            presence_stay_lock: false,
            presence_stay_lock_reason: null,
          },
          committed_result: {
            resolved_current_location_id: sleepHomeId,
            resolved_current_location_name: sleepHomeLoc?.name || 'Home',
            resolved_location_type: 'home',
            resolved_presence_status: 'home',
            resolved_source_reason: requested.requested_source_reason || 'sleep_redirect_from_work',
            redirect_reason: 'sleep_cannot_begin_at_work_moved_home_first',
          },
          // Signal to the caller that sleep must be resubmitted after arrival
          must_resubmit_sleep: true,
        };
      }
      // ── LIVING AND WORKING IN ONE PROPERTY: THE STEP OUT IS AN INTERNAL MOVE ─────
      // Their residence is inside the same building, so returning to it is not an external
      // trip and must never be a permanent deferral. It is still a MOVE, and a move has a
      // DESTINATION — the space their own record occupies here, committed rather than vacated.
      if (_inWorkspaceSpace && sleepHomeId === currentLocId) {
        const _internalMove = resolveInternalResidenceCommit(locationMap[currentLocId], character, currentLocId);
        if (!_internalMove) {
          return { disposition: 'deferred', canonicalFields: {}, reason: 'no_resolved_residential_space_in_property' };
        }
        return {
          disposition: 'redirected',
          canonicalFields: _internalMove,
          committed_result: { ..._internalMove, redirect_reason: 'sleep_moved_within_property_to_residence' },
          must_resubmit_sleep: true,
        };
      }
      // No valid sleep location — defer the sleep request
      return {
        disposition: 'deferred',
        canonicalFields: {},
        reason: 'sleep_requested_at_work_no_valid_sleep_location',
      };
    }

    // ── CLASS IS AN OBLIGATION TOO ────────────────────────────────────────────
    // A residential assignment inside the university never authorizes sleeping through a
    // class the student is enrolled in and attending. The school's own enrollment log and
    // class hours decide — the parent property's category never does. No movement is
    // performed on their behalf, so a sleep request can never dismiss them from class.
    if (hasVerifiedSchoolEnrollment(character, locationMap) && isCharacterOnSchoolSchedule(character, etTime, locationMap)) {
      return {
        disposition: 'deferred',
        canonicalFields: {},
        reason: 'sleep_requested_during_active_class',
      };
    }

    // ── STEPPING OUT OF A WORKSPACE THEY ARE NO LONGER WORKING IN ─────────────
    // Their shift has ended, but their recorded space is still a workspace of the property
    // they live in. Sleep cannot be committed there, and releasing the workspace alone is
    // not an arrival — so the move resolves and commits their own accommodation inside the
    // same property first, and the sleep request is resubmitted against it.
    // Only a property that actually holds residences has internal spaces to step out of. A
    // plain house is its own single space, so there is nothing to move between and nothing
    // to resolve — stepping out there would defer a legitimate sleep for no reason.
    const _stepLoc = currentLocId ? locationMap[currentLocId] : null;
    const _stepHoldsResidences = !!_stepLoc && (
      (Array.isArray(_stepLoc.residential_units) && _stepLoc.residential_units.length > 0) ||
      (Array.isArray(_stepLoc.environments) && _stepLoc.environments.some((e) => e?.type === 'residential'))
    );
    if (_stepHoldsResidences && currentLocId && !isInOwnLivingSpace(_stepLoc, character) &&
        resolveValidSleepLocationId(character, locationMap) === currentLocId) {
      // No residential assignment resolves here, so there is no destination to commit. The
      // step out is deferred rather than fabricated — the workspace is never simply vacated
      // and called an arrival, and no accommodation is invented.
      const _stepOut = resolveInternalResidenceCommit(locationMap[currentLocId], character, currentLocId);
      if (!_stepOut) {
        return { disposition: 'deferred', canonicalFields: {}, reason: 'no_resolved_residential_space_in_property' };
      }
      return {
        disposition: 'redirected',
        canonicalFields: _stepOut,
        committed_result: { ..._stepOut, redirect_reason: 'sleep_moved_within_property_to_residence' },
        must_resubmit_sleep: true,
      };
    }

    let sleepHomeId = requestedLocId || resolveValidSleepLocationId(character, locationMap);
    // Sleeping where they already are is not relocation.
    if (!sleepHomeId && currentLocId && isValidSleepLocationForCharacter(locationMap[currentLocId], character)) sleepHomeId = currentLocId;
    if (!sleepHomeId) {
      return { disposition: 'deferred', canonicalFields: {}, reason: 'no_valid_sleep_location' };
    }
    // ── RESIDENTIAL CIRCUMSTANCE — A PLACE SOMEONE ELSE LIVES IS NOT THEIR BED ─────
    // A place that is physically sleep-able is not thereby this character's sleeping
    // place. An Unhoused Living Space (an encampment, an underpass, a shelter built on the
    // street) belongs to the people who actually live there. A character who has an
    // established residence does not adopt it as an overnight destination: substantial
    // sleep sends them to their own home through the existing redirect. Their own home, a
    // hotel, a shelter, another person's home and their own established living space are
    // untouched, and an incidental nap where they already are stays possible.
    const establishedSleepHomeId = resolveValidSleepLocationId(character, locationMap);
    if (
      requestedStatus === 'sleeping'
      && !(character.presence_stay_lock === true && String(character.presence_stay_lock_reason || '').startsWith('overnight_stay') && character.presence_stay_lock_location_id === sleepHomeId)
      && establishedSleepHomeId
      && sleepHomeId !== establishedSleepHomeId
      && (locationMap[sleepHomeId]?.subtype || []).includes('unhoused_living_space')
    ) {
      const ownHomeLoc = locationMap[establishedSleepHomeId];
      return {
        disposition: 'redirected',
        canonicalFields: {
          resolved_current_location_id: establishedSleepHomeId,
          resolved_current_location_name: ownHomeLoc?.name || 'Home',
          resolved_location_type: 'home',
          resolved_presence_status: 'home',
          resolved_source_reason: 'sleep_redirected_to_own_residence',
          resolved_last_updated_at: new Date().toISOString(),
        },
        committed_result: {
          resolved_current_location_id: establishedSleepHomeId,
          resolved_current_location_name: ownHomeLoc?.name || 'Home',
          resolved_location_type: 'home',
          resolved_presence_status: 'home',
          resolved_source_reason: 'sleep_redirected_to_own_residence',
          redirect_reason: 'sleep_belongs_at_own_residence',
        },
        // Signal to the caller that sleep must be resubmitted after arriving home.
        must_resubmit_sleep: true,
      };
    }

    const sleepHomeLoc = locationMap[sleepHomeId];
    if (!isValidSleepLocationForCharacter(sleepHomeLoc, character)) {
      // Requested location is not a valid sleep location — redirect to valid sleep home
      const validSleepId = resolveValidSleepLocationId(character, locationMap);
      if (validSleepId && validSleepId !== sleepHomeId) {
        const validSleepLoc = locationMap[validSleepId];
        return {
          disposition: 'redirected',
          canonicalFields: {
            resolved_current_location_id: validSleepId,
            resolved_current_location_name: validSleepLoc?.name || 'Home',
            resolved_location_type: 'home',
            resolved_presence_status: 'home',
            resolved_source_reason: 'sleep_redirect_to_valid_location',
            resolved_last_updated_at: new Date().toISOString(),
          },
          committed_result: {
            resolved_current_location_id: validSleepId,
            resolved_current_location_name: validSleepLoc?.name || 'Home',
            resolved_location_type: 'home',
            resolved_presence_status: 'home',
            resolved_source_reason: 'sleep_redirect_to_valid_location',
            redirect_reason: 'requested_location_not_valid_for_sleep',
          },
          must_resubmit_sleep: true,
        };
      }
      return { disposition: 'deferred', canonicalFields: {}, reason: 'requested_sleep_location_invalid' };
    }

    // Sleep can be committed at this location
    const canonicalFields = {
      resolved_current_location_id: sleepHomeId,
      resolved_current_location_name: sleepHomeLoc?.name || 'Home',
      resolved_location_type: 'home',
      resolved_presence_status: requestedStatus,
      resolved_source_reason: requested.requested_source_reason || 'sleep_state',
      resolved_last_updated_at: new Date().toISOString(),
      // Their own sleeping-zone assignment at this residence, as saved in the Places editor.
      resolved_zone: resolveAssignedSleepZone(sleepHomeLoc, character),
      presence_stay_lock: true,
      presence_stay_lock_reason: (character.presence_stay_lock === true && String(character.presence_stay_lock_reason || '').startsWith('overnight_stay') && character.presence_stay_lock_location_id === sleepHomeId) ? character.presence_stay_lock_reason : (requestedStatus === 'sleeping' ? 'sleep_state' : 'nap_state'),
      presence_stay_lock_authority: requested.requested_authority || 'enforceCharacterLocationPresence',
      presence_stay_lock_set_at: etTime.toISOString(),
      presence_stay_lock_created_by: 'system_automation',
    };
    if (requestedStatus === 'sleeping') {
      canonicalFields.last_sleep_start = requested.requested_timestamp || etTime.toISOString();
    } else {
      canonicalFields.last_nap_time = requested.requested_timestamp || etTime.toISOString();
    }
    return {
      disposition: 'accepted',
      canonicalFields,
      committed_result: {
        resolved_current_location_id: sleepHomeId,
        resolved_current_location_name: sleepHomeLoc?.name || 'Home',
        resolved_location_type: 'home',
        resolved_presence_status: requestedStatus,
        resolved_source_reason: requested.requested_source_reason || 'sleep_state',
      },
    };
  }

  // ── PASS-OUT REQUESTED — involuntary collapse, distinct from sleep ──────────
  // Critical-energy pass-out and 19-hour exhaustion are separate callers.
  // Each sends its own cause. This authority evaluates the current state and
  // commits the passed_out transition if valid.
  if (requestedStatus === 'passed_out') {
    // No second pass-out while already sleeping, napping, recovering, or passed out
    if (['sleeping', 'napping', 'passed_out', 'hospitalized'].includes(currentStatus)) {
      return { disposition: 'no_change', canonicalFields: {}, reason: 'already_in_rest_state' };
    }
    const canonicalFields = {
      resolved_presence_status: 'passed_out',
      resolved_source_reason: requested.requested_source_reason || 'passed_out',
      resolved_last_updated_at: new Date().toISOString(),
      presence_stay_lock: true,
      presence_stay_lock_reason: 'pass_out_recovery',
      presence_stay_lock_authority: requested.requested_authority || 'enforceCharacterLocationPresence',
      presence_stay_lock_set_at: etTime.toISOString(),
      presence_stay_lock_created_by: 'system_automation',
      presence_stay_lock_release_condition: 'energy_above_35',
      last_pass_out_at: requested.requested_timestamp || etTime.toISOString(),
    };
    // Pass-out can happen at the current location — it's involuntary collapse
    return {
      disposition: 'accepted',
      canonicalFields,
      committed_result: {
        resolved_current_location_id: currentLocId,
        resolved_current_location_name: character.resolved_current_location_name || 'Current Location',
        resolved_location_type: character.resolved_location_type || 'visit',
        resolved_presence_status: 'passed_out',
        resolved_source_reason: requested.requested_source_reason || 'passed_out',
      },
    };
  }

  // ── WAKE / NAP-END REQUESTED ───────────────────────────────────────────────
  // Existing wake and nap-end callers send the authorized transition.
  // The authority commits the valid post-wake presence and preserves the valid
  // current location unless another authorized transition moves the character.
  // It does NOT automatically force "home".
  if (requestedStatus === 'home' && ['sleeping', 'napping', 'passed_out', 'hospitalized'].includes(currentStatus)) {
    const currentLoc = currentLocId ? locationMap[currentLocId] : null;
    const isAtHome = currentLoc && (currentLoc.category === 'home'
      || character.current_home_location_id === currentLocId
      || (character.vacation_mode === true && character.vacation_home_location_id === currentLocId));
    const overnightHeld = character.presence_stay_lock === true && String(character.presence_stay_lock_reason || '').startsWith('overnight_stay') && !!character.presence_stay_lock_location_id;
    const keepOvernight = overnightHeld && currentStatus === 'napping';
    const wakeLocId = (overnightHeld && character.presence_stay_lock_location_id) || (isAtHome ? currentLocId : resolveValidSleepLocationId(character, locationMap));
    const wakeLoc = wakeLocId ? locationMap[wakeLocId] : null;
    const canonicalFields = {
      resolved_presence_status: 'home',
      resolved_source_reason: requested.requested_source_reason || 'wake',
      resolved_last_updated_at: new Date().toISOString(),
      last_wake_time: requested.requested_timestamp || etTime.toISOString(),
      // ── THE WOKEN SESSION IS CLOSED HERE ────────────────────────────────
      // A wake ends the sleep or nap cycle it interrupted. Its start timestamp and its
      // pending completion are cleared in the same canonical write, so no later reader —
      // a sleep-window evaluation, a duration display, a six-hour guard — can treat the
      // ended cycle as still running and put the person back into it. It says nothing
      // about when they may next sleep: a later cycle simply stamps a new start.
      last_sleep_start: null,
      last_nap_time: null,
      pending_alarm_time: null,
      presence_stay_lock: keepOvernight,
      presence_stay_lock_location_id: keepOvernight ? character.presence_stay_lock_location_id : null,
      presence_stay_lock_reason: keepOvernight ? character.presence_stay_lock_reason : null,
      presence_stay_lock_release_condition: keepOvernight ? 'sleep_complete' : null,
    };
    // THE ACCOMMODATION IS PART OF THE ARRIVAL. This branch answers a wake AND a discharge —
    // 'hospitalized' is one of its rest states — so it returns before the return-home branch
    // below ever runs. The discharge gate had already resolved the residence; without naming
    // it here the arrival committed the property and left the residence empty, which is why a
    // patient reached the right building and stood in its hallway. The space comes from the
    // occupancy the property already assigns; nothing is assigned or invented.
    const _wakeSpace = ownLivingSpaceOf(wakeLocId ? locationMap[wakeLocId] : null, character);
    if (_wakeSpace?.space_id) {
      canonicalFields.presence_space_id = _wakeSpace.space_id;
      canonicalFields.presence_space_name = _wakeSpace.space_name || null;
      canonicalFields.presence_space_location_id = wakeLocId;
    } else if (character.presence_space_location_id !== wakeLocId) {
      canonicalFields.presence_space_id = null;
      canonicalFields.presence_space_name = null;
      canonicalFields.presence_space_location_id = null;
    }
    // A completed discharge ends the stay as a state, so the activity describing it ends with it.
    if (currentStatus === 'hospitalized') canonicalFields.current_activity = '';
    if (wakeLocId && wakeLocId !== currentLocId) {
      canonicalFields.resolved_current_location_id = wakeLocId;
      canonicalFields.resolved_current_location_name = wakeLoc?.name || 'Home';
      canonicalFields.resolved_location_type = 'home';
    }
    return {
      disposition: 'accepted',
      canonicalFields,
      committed_result: {
        resolved_current_location_id: wakeLocId || currentLocId,
        resolved_current_location_name: wakeLoc?.name || character.resolved_current_location_name || 'Home',
        resolved_location_type: 'home',
        resolved_presence_status: 'home',
        resolved_source_reason: requested.requested_source_reason || 'wake',
      },
    };
  }

  // ── RETURN HOME REQUESTED (non-sleep) ──────────────────────────────────────
  // Used by Scene "Leave Together" and other return-home callers when the
  // character is not sleeping. The character is actively returning home with
  // the user. The canonical writer resolves the effective home — Vacation Home
  // during Vacation Mode, permanent home otherwise — through
  // resolveValidSleepLocationId, which already honors vacation_home_location_id.
  // This is a home-resolution operation, not a sleep operation. The permanent
  // home remains stored but is not the effective return-home destination while
  // Vacation Mode is active.
  if (requestedStatus === 'home') {
    const homeLocId = resolveValidSleepLocationId(character, locationMap);
    if (!homeLocId) {
      return { disposition: 'rejected', canonicalFields: {}, reason: 'no_valid_home_location' };
    }
    const homeLoc = locationMap[homeLocId];
    const wasSleeping = currentStatus === 'sleeping' || currentStatus === 'napping';
    // A completed discharge ends the hospital stay as a state, so the descriptive activity
    // that described it ends with it. Leaving "hospitalized" on a discharged character told
    // every reader — including the character themselves — that they were still a patient.
    const wasHospitalized = currentStatus === 'hospitalized';
    const canonicalFields = {
      resolved_current_location_id: homeLocId,
      resolved_current_location_name: homeLoc?.name || 'Home',
      resolved_location_type: 'home',
      resolved_presence_status: 'home',
      resolved_source_reason: requested.requested_source_reason || 'return_home',
      resolved_last_updated_at: new Date().toISOString(),
      presence_stay_lock: false,
      presence_stay_lock_reason: null,
      presence_stay_lock_authority: null,
      presence_stay_lock_location_id: null,
      presence_stay_lock_set_at: null,
      presence_stay_lock_created_by: null,
      travel_status: 'not_traveling',
      travel_destination_location_id: null,
      traveling_to_location_id: null,
      traveling_to_location_name: null,
    };
    // THE ACCOMMODATION IS PART OF THE ARRIVAL. Coming home into a property lands in the
    // residence that property already assigns this person — never in its hallway, and never
    // with the residence silently dropped. The space is read from the occupancy their own
    // record establishes; nothing is assigned or invented, and a place that assigns them no
    // residence is left exactly as it was.
    const _homeSpace = ownLivingSpaceOf(homeLoc, character);
    if (_homeSpace?.space_id) {
      canonicalFields.presence_space_id = _homeSpace.space_id;
      canonicalFields.presence_space_name = _homeSpace.space_name || null;
      canonicalFields.presence_space_location_id = homeLocId;
    } else if (character.presence_space_location_id !== homeLocId) {
      canonicalFields.presence_space_id = null;
      canonicalFields.presence_space_name = null;
      canonicalFields.presence_space_location_id = null;
    }
    if (wasHospitalized) canonicalFields.current_activity = '';
    // ── A DISCHARGED PATIENT'S RESIDENTIAL STATUS FOLLOWS THE DISCHARGE ────────
    // The stay ends as a state, so the residential record must stop describing them as an
    // inpatient. The home they were discharged to is recorded only when they had none, or
    // when the stored home was the medical facility they are leaving — an established
    // different residence is never replaced, and no residence is invented. Housing status is
    // read from the place they actually arrived at, never assumed to be stable housing.
    if (wasHospitalized) {
      const _ownHomeId = character.current_home_location_id || character.home_location_id || null;
      if (!_ownHomeId || _ownHomeId === currentLocId) {
        canonicalFields.current_home_location_id = homeLocId;
      }
      const _destUnhoused = isUnhousedLivingSpace(homeLoc);
      const _destCategory = String(homeLoc?.category || '').toLowerCase();
      canonicalFields.housing_context = _destUnhoused
        ? 'homeless_unsheltered'
        : (_destCategory === 'shelter' ? 'temporary_shelter' : 'stable_home');
      canonicalFields.is_homeless = _destUnhoused === true;
    }
    if (wasSleeping) {
      canonicalFields.last_wake_time = etTime.toISOString();
    }
    return {
      disposition: 'accepted',
      canonicalFields,
      committed_result: {
        resolved_current_location_id: homeLocId,
        resolved_current_location_name: homeLoc?.name || 'Home',
        resolved_location_type: 'home',
        resolved_presence_status: 'home',
        resolved_source_reason: requested.requested_source_reason || 'return_home',
      },
    };
  }

  // ── WORK REQUESTED (at_work) ───────────────────────────────────────────────
  // enforceCharacterWorkSchedule requests at_work when its rules determine
  // the active work obligation requires that transition.
  if (requestedStatus === 'at_work') {
    // Vacation Mode — temporary exemption from work attendance. The employment
    // records stay intact; only enforcement is skipped. Guarding at the sole canonical
    // writer covers every caller, including those that recompute at_work from raw fields.
    if (character.vacation_mode === true) {
      return { disposition: 'rejected', canonicalFields: {}, reason: 'vacation_mode_work_exempt' };
    }
    // Hospitalized characters are in protected recovery — work cannot pull them out.
    if (character.resolved_presence_status === 'hospitalized') {
      return { disposition: 'rejected', canonicalFields: {}, reason: 'hospitalized_work_blocked' };
    }
    // Passed-out characters are in an involuntary recovery state with its own
    // existing release condition (energy_above_35). A stale or continuous
    // "00:00–23:59" work-schedule lock must not override that existing
    // recovery authority. This handler rejects the invalid at_work request;
    // the calling scheduler (enforceCharacterWorkSchedule) releases any stale
    // persisted work lock through the existing authorized release pathway
    // (requested_lock_release → lines 718-742 of this function) so the lock
    // is actually cleared rather than merely ignored. The recovery pathway
    // (pass-out handler / simulateActiveCharacterNeeds) retains authority
    // until the existing release condition is met.
    if (character.resolved_presence_status === 'passed_out') {
      return { disposition: 'rejected', canonicalFields: {}, reason: 'passed_out_work_blocked' };
    }
    // Critically ill — health below 20 is a biological emergency. Shared safeguard
    // for BOTH linked and rabbit-hole work — must execute before either branch.
    if ((character.health_value ?? 80) < 20) {
      return { disposition: 'rejected', canonicalFields: {}, reason: 'health_critical_work_blocked' };
    }
    // WORK LOCK LIFETIME — a work lock is a claim about a shift, so it must end when
    // that shift ends. A lock with no expiry has no release authority of its own: if the
    // shift-end pass is ever missed (a yielded sweep, a timeout, a 503), the character
    // stays locked to work indefinitely and its stale state re-asserts itself forever.
    // The expiry is the shift's own end time in Eastern Time, so the existing validator's
    // expiration check releases it on time without any further pass having to run.
    const shiftEndLockExpiry = (() => {
      const _shift = (requested.requested_location_id && locationMap?.[requested.requested_location_id]?.worker_shifts?.[character.id])
        || (character.work_start_time && character.work_end_time
          ? { start: character.work_start_time, end: character.work_end_time }
          : null);
      if (!_shift?.end) return null;
      const [eh, em] = String(_shift.end).split(':').map(Number);
      if (Number.isNaN(eh) || Number.isNaN(em)) return null;
      // Build the end instant in Eastern Time, then convert to a real UTC instant.
      const endET = new Date(etTime.getTime());
      endET.setHours(eh, em, 0, 0);
      if (endET.getTime() <= etTime.getTime()) endET.setDate(endET.getDate() + 1);
      const offsetMs = new Date(endET.toLocaleString('en-US', { timeZone: 'America/New_York' })).getTime()
        - new Date(endET.toLocaleString('en-US', { timeZone: 'UTC' })).getTime();
      return new Date(endET.getTime() - offsetMs).toISOString();
    })();
    // RABBIT-HOLE WORKPLACE — only for scheduler-authority requests with no linked location.
    // The saved occupation entry (primary or additional) determines classification:
    //   - Non-null saved location_id → linked workplace (even if the record is missing)
    //   - Null saved location_id + explicit rabbit-hole flag → intentional rabbit-hole
    // A missing linked record is an integrity error, NOT a rabbit-hole inference.
    if (!requestedLocId && requested.requested_location_name) {
      // Require scheduler authority — no other caller may commit a null-location work presence
      if (requested.requested_authority !== 'enforceCharacterWorkSchedule' &&
          requested.requested_authority !== 'autonomousCharacterMovement') {
        return { disposition: 'rejected', canonicalFields: {}, reason: 'rabbit_hole_requires_scheduler_authority' };
      }
      // Validate against saved rabbit-hole occupation entries — use ONLY the actual saved
      // destination name (occupation_location_name for primary, location_name for additional).
      // Never use workplace_type or category as a name equivalent.
      // Discriminator: saved location ID absent AND saved is_rabbit_hole flag explicitly true.
      // A saved name alone must not classify an occupation as a rabbit hole.
      const _rhNames = [];
      // One Truth safeguard: is_rabbit_hole flag is the authority for
      // rabbit-hole classification. A stale occupation_location_id from a
      // former linked job must NOT prevent the active rabbit-hole employment
      // from being recognized.
      {
        const isRH = character.work_details?.is_rabbit_hole === true;
        if (isRH && character.occupation_location_name) {
          _rhNames.push(character.occupation_location_name);
        }
      }
      if (Array.isArray(character.additional_occupation_locations)) {
        for (const entry of character.additional_occupation_locations) {
          if (entry.location_id) continue;
          const isRH = entry.is_rabbit_hole === true;
          if (isRH && entry.location_name) {
            _rhNames.push(entry.location_name);
          }
        }
      }
      if (_rhNames.length === 0) {
        return { disposition: 'rejected', canonicalFields: {}, reason: 'no_rabbit_hole_occupation_configured' };
      }
      if (!_rhNames.includes(requested.requested_location_name)) {
        return { disposition: 'rejected', canonicalFields: {}, reason: 'rabbit_hole_occupation_name_not_matched' };
      }
      const wasSleeping = currentStatus === 'sleeping' || currentStatus === 'napping';
      const canonicalFields = {
        resolved_current_location_id: 'rabbit_hole',
        resolved_current_location_name: requested.requested_location_name,
        resolved_location_type: 'rabbit_hole',
        resolved_presence_status: 'at_work',
        resolved_source_reason: requested.requested_source_reason || 'work_schedule',
        resolved_last_updated_at: new Date().toISOString(),
        presence_stay_lock: true,
        presence_stay_lock_reason: 'work_shift',
        presence_stay_lock_authority: 'enforceCharacterWorkSchedule',
        presence_stay_lock_set_at: etTime.toISOString(),
        presence_stay_lock_created_by: 'system_automation',
        // The lock lives exactly as long as the shift it describes.
        presence_stay_lock_expires_at: shiftEndLockExpiry,
        presence_stay_lock_release_condition: 'shift_end',
        presence_stay_lock_location_id: null,
      };
      if (wasSleeping) {
        canonicalFields.last_wake_time = etTime.toISOString();
      }
      return {
        disposition: 'accepted',
        canonicalFields,
        committed_result: {
          resolved_current_location_id: 'rabbit_hole',
          resolved_current_location_name: requested.requested_location_name,
          resolved_location_type: 'rabbit_hole',
          resolved_presence_status: 'at_work',
          resolved_source_reason: requested.requested_source_reason || 'work_schedule',
          was_woken_from_sleep: wasSleeping,
        },
      };
    }
    // ── EVERY ESTABLISHED ASSIGNMENT IS EVALUATED ────────────────────────────
    // A character may hold several jobs, each with its own workplace and schedule. The
    // assignment that decides is the one whose OWN shift is running right now — never
    // "the primary job" by default — and an inactive shift at one employer never
    // invalidates an active shift at another. Schedule sources follow the same priority
    // as the rest of the app: the workplace's own worker_shifts entry, then the
    // character-level schedule (primary job), then the job entry's own times.
    const _jobLocIds = [];
    if (character.occupation_location_id) _jobLocIds.push(character.occupation_location_id);
    for (const _e of (character.additional_occupation_locations || [])) {
      if (_e.location_id && !_jobLocIds.includes(_e.location_id)) _jobLocIds.push(_e.location_id);
    }
    const _scheduledAt = (locId) => {
      const loc = locationMap[locId];
      const shift = loc?.worker_shifts?.[character.id];
      if (shift?.start && shift?.end) return isOnShiftNow(shift, etTime, character.work_days);
      if (locId === character.occupation_location_id || locId === character.current_work_location_id) {
        if (isCharacterOnWorkSchedule(character, etTime)) return true;
      }
      const entry = (character.additional_occupation_locations || []).find((e) => e.location_id === locId);
      if (entry?.shift_start && entry?.shift_end) {
        return isOnShiftNow({ start: entry.shift_start, end: entry.shift_end, days: entry.work_days || null }, etTime);
      }
      // No schedule recorded for this job. Scheduled enforcement never asserts one —
      // employment alone is not an obligation — while an explicit user direction
      // (Go to Work) keeps its existing off-schedule permission.
      return requested.requested_authority !== 'enforceCharacterWorkSchedule'
        && requested.requested_authority !== 'autonomousCharacterMovement';
    };
    // Employment decides WHERE someone works. A named workplace that is not one of this
    // character's own established assignments is never accepted, so working status can
    // never be committed at a place the character does not work.
    if (requestedLocId && _jobLocIds.length > 0 && !_jobLocIds.includes(requestedLocId)) {
      return { disposition: 'rejected', canonicalFields: {}, reason: 'requested_location_is_not_assigned_workplace' };
    }
    // The workplace the caller named, or — when none is named — the assignment that is
    // running right now, so a secondary job is never ignored.
    const workLocId = requestedLocId || _jobLocIds.find((id) => _scheduledAt(id)) || character.occupation_location_id;
    if (!workLocId) {
      return { disposition: 'rejected', canonicalFields: {}, reason: 'no_work_location' };
    }
    const workLoc = locationMap[workLocId];
    if (!_scheduledAt(workLocId)) {
      return { disposition: 'rejected', canonicalFields: {}, reason: 'not_scheduled_at_this_workplace' };
    }
    // A business inside this property governs its own access. Employment there
    // never authorizes a work presence after that business has closed.
    const _requestedEmployerWorkplace = resolveEmployerWorkplace(character, workLoc);
    if (_requestedEmployerWorkplace && !isWorkplaceOpenNow(_requestedEmployerWorkplace, etTime)) {
      return { disposition: 'rejected', canonicalFields: {}, reason: 'employer_workspace_closed' };
    }
    const wasSleeping = currentStatus === 'sleeping' || currentStatus === 'napping';
    const canonicalFields = {
      resolved_current_location_id: workLocId,
      resolved_current_location_name: workLoc?.name || character.occupation_location_name || 'Work',
      resolved_location_type: 'work',
      resolved_presence_status: 'at_work',
      resolved_source_reason: requested.requested_source_reason || 'work_schedule',
      resolved_last_updated_at: new Date().toISOString(),
      // Their predominant working zone at THIS employer, as saved in the Places editor.
      resolved_zone: resolveAssignedWorkZone(workLoc, character, _requestedEmployerWorkplace),
      presence_stay_lock: true,
      presence_stay_lock_reason: 'work_shift',
      presence_stay_lock_authority: 'enforceCharacterWorkSchedule',
      presence_stay_lock_set_at: etTime.toISOString(),
      presence_stay_lock_location_id: workLocId,
      presence_stay_lock_created_by: 'system_automation',
      // The lock lives exactly as long as the shift it describes.
      presence_stay_lock_expires_at: shiftEndLockExpiry,
      presence_stay_lock_release_condition: 'shift_end',
    };
    if (wasSleeping) {
      canonicalFields.last_wake_time = etTime.toISOString();
    }
    return {
      disposition: 'accepted',
      canonicalFields,
      committed_result: {
        resolved_current_location_id: workLocId,
        resolved_current_location_name: workLoc?.name || character.occupation_location_name || 'Work',
        resolved_location_type: 'work',
        resolved_presence_status: 'at_work',
        resolved_source_reason: requested.requested_source_reason || 'work_schedule',
        // THE ESTABLISHMENT IS WHERE THE WORK HAPPENS; THE BUILDING IS ONLY ITS ADDRESS.
        // The committed workplace is carried with the committed presence so the arrival
        // notification and every other reader name the same space. It is read from the
        // property's existing workplaces[] assignment — nothing is created or reassigned.
        resolved_workplace_id: _requestedEmployerWorkplace?.workplace_id || null,
        resolved_workplace_name: _requestedEmployerWorkplace?.name || null,
        was_woken_from_sleep: wasSleeping,
      },
    };
  }

  // ── WORK END REQUESTED — obligation ending, not a canonical presence state ──
  // When the shift ends, the caller sends the work-end condition. The authority
  // determines the valid resulting canonical location and presence.
  // Work end does NOT automatically mean "home".
  if (requested.requested_work_end === true) {
    if (currentStatus !== 'at_work' && currentLocId !== character.occupation_location_id) {
      return { disposition: 'no_change', canonicalFields: {}, reason: 'not_at_work' };
    }
    // Resolve valid post-work location — typically home, but not forced
    const homeLocId = character.current_home_location_id || character.home_location_id;
    if (!homeLocId) {
      // No home — just clear the work lock and let the character remain
      const canonicalFields = {
        presence_stay_lock: false,
        presence_stay_lock_reason: null,
        presence_stay_lock_authority: null,
        presence_stay_lock_location_id: null,
        presence_stay_lock_set_at: null,
        presence_stay_lock_created_by: null,
        resolved_source_reason: requested.requested_source_reason || 'work_end',
        resolved_last_updated_at: new Date().toISOString(),
      };
      return {
        disposition: 'accepted',
        canonicalFields,
        committed_result: {
          resolved_current_location_id: currentLocId,
          resolved_current_location_name: character.resolved_current_location_name || 'Work',
          resolved_location_type: character.resolved_location_type || 'work',
          resolved_presence_status: currentStatus,
          resolved_source_reason: requested.requested_source_reason || 'work_end',
        },
      };
    }
    const homeLoc = locationMap[homeLocId];
    const energy = character.energy_value ?? 75;
    const needsPostWorkSleep = energy < 40;
    // MOVEMENT FIRST: commit the character home awake. The work lock is released.
    // No sleep-start timestamp, no sleep lock, and no sleep record is created
    // during the movement commit. If the character cannot remain awake (low
    // energy), set must_resubmit_sleep so the caller submits a separate
    // sleeping request after arrival. Only that follow-up commits sleeping,
    // applies the sleep lock, stamps last_sleep_start, and allows sleep records.
    const canonicalFields = {
      resolved_current_location_id: homeLocId,
      resolved_current_location_name: homeLoc?.name || 'Home',
      resolved_location_type: 'home',
      resolved_presence_status: 'home',
      resolved_source_reason: requested.requested_source_reason || 'work_end',
      resolved_last_updated_at: new Date().toISOString(),
      presence_stay_lock: false,
      presence_stay_lock_reason: null,
      presence_stay_lock_authority: null,
      presence_stay_lock_location_id: null,
      presence_stay_lock_set_at: null,
      presence_stay_lock_created_by: null,
    };
    return {
      disposition: 'accepted',
      canonicalFields,
      committed_result: {
        resolved_current_location_id: homeLocId,
        resolved_current_location_name: homeLoc?.name || 'Home',
        resolved_location_type: 'home',
        resolved_presence_status: 'home',
        resolved_source_reason: requested.requested_source_reason || 'work_end',
        post_work_sleep_needed: needsPostWorkSleep,
      },
      must_resubmit_sleep: needsPostWorkSleep,
    };
  }

  // ── SCHOOL REQUESTED (at_school) ───────────────────────────────────────────
  if (requestedStatus === 'at_school') {
    // Hospitalized characters are in protected recovery — school cannot pull them out.
    if (character.resolved_presence_status === 'hospitalized') {
      return { disposition: 'rejected', canonicalFields: {}, reason: 'hospitalized_school_blocked' };
    }
    const schoolLocId = requestedLocId || character.education_location_id;
    if (!schoolLocId) {
      return { disposition: 'rejected', canonicalFields: {}, reason: 'no_school_location' };
    }
    const schoolLoc = locationMap[schoolLocId];
    // Required attendance is an authorized interruption: it ends the active sleep cycle.
    const wasSleepingBeforeSchool = currentStatus === 'sleeping' || currentStatus === 'napping';
    const canonicalFields = {
      ...(wasSleepingBeforeSchool ? { last_wake_time: etTime.toISOString() } : {}),
      resolved_current_location_id: schoolLocId,
      resolved_current_location_name: schoolLoc?.name || character.education_location_name || 'School',
      resolved_location_type: 'school',
      resolved_presence_status: 'at_school',
      resolved_source_reason: requested.requested_source_reason || 'school_schedule',
      resolved_last_updated_at: new Date().toISOString(),
      presence_stay_lock: true,
      presence_stay_lock_reason: 'school_schedule',
      presence_stay_lock_authority: 'enforceCharacterLocationPresence',
      presence_stay_lock_set_at: etTime.toISOString(),
      presence_stay_lock_location_id: schoolLocId,
      presence_stay_lock_created_by: 'system_automation',
    };
    return {
      disposition: 'accepted',
      canonicalFields,
      committed_result: {
        resolved_current_location_id: schoolLocId,
        resolved_current_location_name: schoolLoc?.name || character.education_location_name || 'School',
        resolved_location_type: 'school',
        resolved_presence_status: 'at_school',
        resolved_source_reason: requested.requested_source_reason || 'school_schedule',
      },
    };
  }

  // ── RELOCATION / VISIT REQUESTED ────────────────────────────────────────────
  // Used by processScheduledRelocations, autonomousCharacterMovement, and
  // other travel/visit callers. The caller sends the destination and reason.
  if (requestedStatus === 'visiting' || requested.requested_relocation === true) {
    const destLocId = requestedLocId;
    if (!destLocId) {
      return { disposition: 'rejected', canonicalFields: {}, reason: 'no_destination' };
    }
    // ── MANDATORY COURT APPEARANCE ─────────────────────────────────────────────
    // A court summons is not a discretionary travel request: it is the legal
    // authorization for every required participant's presence at the courthouse.
    // Ordinary travel eligibility therefore does not govern it — custody, house
    // arrest and hospitalization do not prevent a required appearance, and the
    // destination does not have to sit inside this account's own travel scope.
    // Only the resolved presence is committed here; every legal status field
    // (is_jailed, house_arrest_active, incarceration_status, sentence, treatment)
    // is left exactly as it was, so a person under custody remains in custody.
    // Ordinary travel's confinement and care gates do not apply to it (see above).
    if (!_isCourtAppearance && (character.is_jailed || character.house_arrest_active)) {
      return { disposition: 'rejected', canonicalFields: {}, reason: 'confinement_block' };
    }
    if (!_isCourtAppearance && character.resolved_presence_status === 'hospitalized') {
      return { disposition: 'rejected', canonicalFields: {}, reason: 'hospitalized_relocation_blocked' };
    }
    // RABBIT HOLE — intentional off-screen destination positively established by
    // an authorized movement pathway (chat commitment, user teleport, scheduled
    // relocation). The placeholder ID "rabbit_hole" is a valid canonical location
    // ID — NOT a failed lookup. Do NOT attempt a locationMap lookup.
    if (destLocId === 'rabbit_hole') {
      const destName = requested.requested_location_name || character.resolved_current_location_name || 'Off-screen';
      // An arrival is an event, not a reaffirmation. Re-committing the establishment they are
      // already standing in — opening Scenes, leaving Scenes, another activity in the same
      // place — must not restart the ordinary visit. Every off-screen establishment shares one
      // marker, so the establishment's own NAME tells one visit from another.
      const _offScreenKey = (value) => String(value || '').replace(/[^a-z0-9]+/gi, ' ').trim().toLowerCase();
      const _sameOffScreenEstablishment =
        character.resolved_current_location_id === 'rabbit_hole' &&
        !!character.last_arrived_time &&
        _offScreenKey(character.resolved_current_location_name) === _offScreenKey(destName);
      const canonicalFields = {
        resolved_current_location_id: 'rabbit_hole',
        resolved_current_location_name: destName,
        resolved_location_type: requested.requested_location_type || 'rabbit_hole',
        resolved_presence_status: requestedStatus || 'visiting',
        resolved_source_reason: requested.requested_source_reason || 'relocation',
        resolved_last_updated_at: new Date().toISOString(),
        last_arrived_time: _sameOffScreenEstablishment ? character.last_arrived_time : etTime.toISOString(),
        travel_status: 'not_traveling',
        travel_destination_location_id: null,
        traveling_to_location_id: null,
        traveling_to_location_name: null,
      };
      if (requested.clear_stay_lock) {
        canonicalFields.presence_stay_lock = false;
        canonicalFields.presence_stay_lock_reason = null;
      }
      return {
        disposition: 'accepted',
        canonicalFields,
        committed_result: {
          resolved_current_location_id: 'rabbit_hole',
          resolved_current_location_name: destName,
          resolved_location_type: requested.requested_location_type || 'rabbit_hole',
          resolved_presence_status: requestedStatus || 'visiting',
          resolved_source_reason: requested.requested_source_reason || 'relocation',
        },
      };
    }
    // The courthouse resolves from the summons itself when it is not part of this
    // account's own location scope (a shared or cross-account venue). The summons is
    // the authorization, so an out-of-scope venue is never a travel refusal here.
    let destLoc = locationMap[destLocId];
    if (!destLoc && _isCourtAppearance) {
      destLoc = { id: destLocId, name: requested.requested_location_name || 'Courthouse' };
    }
    if (!destLoc) {
      // If this account's own places could not be retrieved at all, the destination's
      // absence is that retrieval failure — never a verdict that the place is out of scope.
      return {
        disposition: 'rejected',
        canonicalFields: {},
        reason: locationLoadFailed ? 'location_load_failed' : 'destination_not_in_scope',
      };
    }
    // ── DESTINATION-TYPE VACATION ELIGIBILITY GUARD ──────────────────────────
    // A location with location_type === 'destination' is restricted autonomous
    // travel. It is eligible ONLY when BOTH conditions are true for this character:
    //   1. character.vacation_mode === true
    //   2. character.vacation_location_ids includes this destination's canonical ID
    // This guard is the shared eligibility authority at the canonical writer —
    // it catches every caller that routes here, not just autonomousCharacterMovement.
    // User-confirmed scheduled relocations (explicit user travel commitments) are
    // exempt: the user explicitly chose the destination, so Vacation Mode
    // authority does not apply. Home/work/school paths use different presence
    // statuses and are not caught by this visit/relocation branch.
    const _isUserConfirmedRelocation = (requested.requested_source_reason || '').startsWith('scheduled_user_confirmed') ||
      (requested.requested_authority || '').startsWith('processScheduledRelocations') ||
      // Attendance at a government event the user set up is an explicit, user-directed
      // placement of specific people — not restricted autonomous travel.
      requested.requested_authority === 'GovernmentVenueAttendance';
    // A WORLD IS A LIVED-IN PLACE, NOT AN OFF-MAP DESTINATION. People live, work and visit
    // inside it, so ordinary movement into it is not restricted travel. Reading its
    // location_type alone refused every move into a World, which is why its residents never
    // left their residences. Only a genuine Destination — a travel-only place that is neither
    // a World nor a residential area — stays restricted to an authorized vacation.
    const _destVenueTypes = destLoc.venue_types || [];
    const _isLivedInPlace = _destVenueTypes.includes('world')
      || _destVenueTypes.includes('shared_residence')
      || ['city', 'town', 'village', 'neighborhood', 'district', 'slum', 'state', 'country', 'campus']
        .includes(destLoc.parent_location_type || '');
    if (!_isUserConfirmedRelocation && destLoc.location_type === 'destination' && !_isLivedInPlace) {
      const _vacModeOn = character.vacation_mode === true;
      const _vacIds = Array.isArray(character.vacation_location_ids) ? character.vacation_location_ids : [];
      if (!(_vacModeOn && _vacIds.includes(destLocId))) {
        return {
          disposition: 'rejected',
          canonicalFields: {},
          reason: 'destination_vacation_eligibility_blocked',
          destination_eligibility: {
            location_type: 'destination',
            vacation_mode: _vacModeOn,
            selected: _vacIds.includes(destLocId),
          },
        };
      }
    }
    const wasSleeping = currentStatus === 'sleeping' || currentStatus === 'napping';
    // An arrival is an event. Re-committing the establishment they already stand in is not a
    // new arrival, so the ordinary visit keeps running from when they actually got here.
    // The internal space is compared with the space the character actually occupies
    // (presence_space_id). presence_space_location_id is the PARENT location of that space,
    // never the space itself — comparing the two classified every reaffirmation as a new
    // arrival, and moving between zones of one establishment as a new visit.
    const _sameEstablishment =
      character.resolved_current_location_id === destLocId &&
      (requested.requested_space_id || null) === (character.presence_space_id || null);
    const canonicalFields = {
      resolved_current_location_id: destLocId,
      resolved_current_location_name: destLoc.name,
      resolved_location_type: requested.requested_location_type || 'visit',
      resolved_presence_status: requestedStatus || 'visiting',
      resolved_source_reason: requested.requested_source_reason || 'relocation',
      resolved_last_updated_at: new Date().toISOString(),
      last_arrived_time: (_sameEstablishment && character.last_arrived_time) || etTime.toISOString(),
      // Clear any stale travel fields
      travel_status: 'not_traveling',
      travel_destination_location_id: null,
      traveling_to_location_id: null,
      traveling_to_location_name: null,
    };
    // Scene "Stay Behind" passes stay-lock fields — commit them atomically with
    // the presence transition so the lock and the presence are never out of sync.
    if (requested.requested_stay_lock === true) {
      canonicalFields.presence_stay_lock = true;
      canonicalFields.presence_stay_lock_location_id = destLocId;
      canonicalFields.presence_stay_lock_set_at = etTime.toISOString();
      canonicalFields.presence_stay_lock_reason = requested.presence_stay_lock_reason || 'user_scene_stay';
      canonicalFields.presence_stay_lock_authority = requested.presence_stay_lock_authority || 'SceneExit';
      canonicalFields.presence_stay_lock_release_condition = requested.presence_stay_lock_release_condition || 'scene_end';
      canonicalFields.presence_stay_lock_created_by = requested.presence_stay_lock_created_by || 'user';
      // A caller may bound its own lock (an event that ends on its own). The existing
      // stay-lock validator releases an expired lock through its normal expiration path.
      canonicalFields.presence_stay_lock_expires_at = requested.presence_stay_lock_expires_at || null;
    } else if (requested.clear_stay_lock) {
      canonicalFields.presence_stay_lock = false;
      canonicalFields.presence_stay_lock_reason = null;
    }
    // If transitioning from sleep to visiting (e.g., user traveled with a
    // sleeping character), wake them — clear sleep lock and stamp last_wake_time.
    if (wasSleeping) {
      canonicalFields.last_wake_time = etTime.toISOString();
      if (!requested.requested_stay_lock) {
        canonicalFields.presence_stay_lock = false;
        canonicalFields.presence_stay_lock_reason = null;
        canonicalFields.presence_stay_lock_authority = null;
      }
    }
    return {
      disposition: 'accepted',
      canonicalFields,
      committed_result: {
        resolved_current_location_id: destLocId,
        resolved_current_location_name: destLoc.name,
        resolved_location_type: requested.requested_location_type || 'visit',
        resolved_presence_status: requestedStatus || 'visiting',
        resolved_source_reason: requested.requested_source_reason || 'relocation',
      },
    };
  }

  // ── HOSPITALIZATION REQUESTED ──────────────────────────────────────────────
  // A medical crisis uses the existing travel/admission path: the character is
  // physically moved to the hospital already listed in the app — the existing
  // medical-category location (the same convention autonomousCharacterMovement
  // uses to identify hospitals). The committed result carries the hospital as
  // the authoritative location so homepage, Travel, Chat, and Text all agree;
  // no surface shows home while another shows hospital. No status bars are
  // refilled here — recovery is progressive via the hospitalized context rates.
  if (requestedStatus === 'hospitalized') {
    // Resolve the hospital once (existing medical-category location, the same
    // convention autonomousCharacterMovement uses to identify hospitals).
    let hospitalLocId = requestedLocId || null;
    let hospitalLoc = hospitalLocId ? locationMap[hospitalLocId] : null;
    if (!hospitalLoc || (hospitalLoc.category || '').toLowerCase() !== 'medical') {
      const medLoc = Object.values(locationMap).find(l => (l.category || '').toLowerCase() === 'medical');
      if (medLoc) { hospitalLoc = medLoc; hospitalLocId = medLoc.id; }
    }
    if (currentStatus === 'hospitalized') {
      // Already hospitalized. The original hospitalization may have committed the
      // presence WITHOUT moving the location to the hospital — the "Home —
      // Hospitalized" violation (resolved_presence_status='hospitalized' but
      // resolved_current_location_id is still home, resolved_location_type is
      // not 'medical'). Reconcile the committed location to the hospital using
      // the same resolution as a fresh admission. This is the existing
      // hospitalization handler completing the move it committed; no new rule.
      // If the location is already the hospital (or no hospital exists), there
      // is nothing to do.
      const currentLoc = currentLocId ? locationMap[currentLocId] : null;
      const currentIsMedical = currentLoc && (currentLoc.category || '').toLowerCase() === 'medical';
      if (currentIsMedical || !hospitalLocId) {
        return { disposition: 'no_change', canonicalFields: {} };
      }
      const canonicalFields = {
        resolved_current_location_id: hospitalLocId,
        resolved_current_location_name: hospitalLoc?.name || 'Hospital',
        resolved_location_type: 'medical',
        resolved_last_updated_at: new Date().toISOString(),
      };
      return {
        disposition: 'accepted',
        canonicalFields,
        committed_result: {
          resolved_current_location_id: hospitalLocId,
          resolved_current_location_name: hospitalLoc?.name || 'Hospital',
          resolved_location_type: 'medical',
          resolved_presence_status: 'hospitalized',
          resolved_source_reason: character.resolved_source_reason || 'medical_emergency',
        },
      };
    }
    // ONE TRUTH SAFEGUARD: Hospitalization requires an actual medical facility.
    // A character cannot be "hospitalized" at their home — that is an invalid
    // state. The hospital is resolved from the location map, which includes the
    // account's own medical-category locations PLUS admin-shared medical
    // locations (scope: 'shared') as a fallback when the account owns none. If
    // no medical-category location exists in either set, REJECT the transition
    // rather than committing an invalid hospitalized-at-home state.
    if (!hospitalLocId) {
      return {
        disposition: 'rejected',
        reason: 'no_medical_facility_available',
        canonicalFields: {},
      };
    }
    const canonicalFields = {
      resolved_presence_status: 'hospitalized',
      resolved_source_reason: requested.requested_source_reason || 'medical_emergency',
      resolved_last_updated_at: new Date().toISOString(),
      current_activity: 'hospitalized — health collapsed',
      resolved_location_type: 'medical',
      resolved_current_location_id: hospitalLocId,
      resolved_current_location_name: hospitalLoc?.name || 'Hospital',
    };
    // One-time stabilization — applied exactly once at the admission commit.
    // These are fixed amounts, NOT recurring rates. Remaining hospitalized
    // never re-triggers this; only a new admission (after discharge) does.
    canonicalFields.hunger_value  = _clampNeed((character.hunger_value  ?? 70) + HOSPITAL_STABILIZATION.hunger);
    canonicalFields.energy_value  = _clampNeed((character.energy_value  ?? 75) + HOSPITAL_STABILIZATION.energy);
    canonicalFields.social_value  = _clampNeed((character.social_value  ?? 65) + HOSPITAL_STABILIZATION.social);
    canonicalFields.health_value  = _clampNeed((character.health_value  ?? 80) + HOSPITAL_STABILIZATION.health);
    canonicalFields.mental_value  = _clampNeed((character.mental_value  ?? 70) + HOSPITAL_STABILIZATION.mental);
    canonicalFields.hygiene_value = _clampNeed((character.hygiene_value ?? 75) + HOSPITAL_STABILIZATION.hygiene);
    canonicalFields.comfort_value  = _clampNeed((character.comfort_value  ?? 70) + HOSPITAL_STABILIZATION.comfort);
    return {
      disposition: 'accepted',
      canonicalFields,
      committed_result: {
        resolved_current_location_id: hospitalLocId,
        resolved_current_location_name: hospitalLoc?.name || 'Hospital',
        resolved_location_type: 'medical',
        resolved_presence_status: 'hospitalized',
        resolved_source_reason: requested.requested_source_reason || 'medical_emergency',
      },
    };
  }

  // ── LOCK RELEASE REQUESTED ─────────────────────────────────────────────────
  if (requested.requested_lock_release === true) {
    const canonicalFields = {
      presence_stay_lock: false,
      presence_stay_lock_reason: null,
      presence_stay_lock_authority: null,
      presence_stay_lock_location_id: null,
      presence_stay_lock_set_at: null,
      presence_stay_lock_expires_at: null,
      presence_stay_lock_release_condition: null,
      presence_stay_lock_created_by: null,
    };
    return {
      disposition: 'accepted',
      canonicalFields,
      committed_result: {
        resolved_current_location_id: currentLocId,
        resolved_current_location_name: character.resolved_current_location_name,
        resolved_location_type: character.resolved_location_type,
        resolved_presence_status: currentStatus,
        resolved_source_reason: character.resolved_source_reason,
        lock_released: true,
      },
    };
  }

  // ── EXPLICIT REQUEST NOT APPLICABLE TO CURRENT STATE ───────────────────────
  // An explicit requested transition was submitted but did not match any
  // applicable handler above. The requested transition is not applicable to
  // the current canonical state (e.g., a wake request when the character is
  // not sleeping/napping/passed_out). Return a noncommitting disposition.
  // Do NOT fall through to legacy recompute — that would commit an unrelated
  // state (e.g., at_work) merely because another world condition is active.
  if (hasAnyRequest) {
    return {
      disposition: 'no_longer_applicable',
      canonicalFields: {},
      reason: 'requested_transition_not_applicable_to_current_state',
      committed_result: null,
    };
  }

  // ── FALLBACK: legacy recompute (only when no requested transition) ────────
  return evaluateLegacyRecompute(character, locationMap, etTime, activeStoryEventVenue);
}

/**
 * Legacy recompute path — when no specific transition is requested, the
 * authority recomputes the resolved location using the inline resolver
 * (aligned with src/lib/locationResolutionEngine.js).
 */
function evaluateLegacyRecompute(character, locationMap, etTime, activeStoryEventVenue = null) {
  // ── ENDED STORY EVENT RELEASE ──────────────────────────────────────────────
  // A completed Story Event is history, not presence. Once the event window has
  // passed, the venue it committed must stop being the character's authoritative
  // location: the character is re-resolved from their own schedules, home and
  // routines, and the venue timestamp is cleared so nothing downstream can keep
  // pinning them to the event location. The event record itself is untouched.
  // Rest/medical states are left alone — a sleeping or hospitalized character is
  // not moved by an event ending.
  const _restStates = ['sleeping', 'napping', 'passed_out', 'hospitalized'];
  const _venueExpired =
    character.resolved_source_reason === 'story_event_venue' &&
    !!character.story_event_venue_until &&
    Date.now() > new Date(character.story_event_venue_until).getTime() &&
    !_restStates.includes(character.resolved_presence_status);
  const _releaseBase = _venueExpired
    ? {
        ...character,
        resolved_current_location_id: null,
        resolved_current_location_name: null,
        resolved_location_type: null,
        resolved_presence_status: null,
        resolved_source_reason: null,
        story_event_venue_until: null,
      }
    : character;

  const resolved = applyVacationResidenceAuthority(
    character,
    computeResolvedLocation(_releaseBase, locationMap, etTime, activeStoryEventVenue),
    locationMap
  );
  const stored = buildStoredState(character);
  // An orphaned rest lock is not a rest: once the committed presence is no longer that rest,
  // the lock has no authority and must not block movement or the next sleep.
  const _orphanedRestLock = character.presence_stay_lock === true
    && ['sleep_state', 'nap_state', 'pass_out_recovery'].includes(String(character.presence_stay_lock_reason || ''))
    && !['sleeping', 'napping', 'passed_out'].includes(String(resolved.resolved_presence_status || ''));
  if (!hasChanged(resolved, stored) && !_orphanedRestLock) {
    return { disposition: 'no_change', canonicalFields: {} };
  }
  const canonicalFields = {
    resolved_current_location_id: resolved.resolved_current_location_id,
    resolved_current_location_name: resolved.resolved_current_location_name,
    resolved_location_type: resolved.resolved_location_type,
    resolved_presence_status: resolved.resolved_presence_status,
    resolved_source_reason: resolved.resolved_source_reason,
    resolved_last_updated_at: new Date().toISOString(),
    story_event_venue_until: activeStoryEventVenue?.activeUntil || null,
  };
  if (resolved.resolved_current_location_id && character.presence_space_location_id === resolved.resolved_current_location_id) { // this pass rewrites the descriptive presence and never moves anyone, so it must not strip the residence a movement committed
    canonicalFields.presence_space_id = character.presence_space_id || null;
    canonicalFields.presence_space_name = character.presence_space_name || null;
    canonicalFields.presence_space_location_id = character.presence_space_location_id;
  }
  if (_orphanedRestLock) Object.assign(canonicalFields, {
    presence_stay_lock: false, presence_stay_lock_reason: null, presence_stay_lock_authority: null,
    presence_stay_lock_location_id: null, presence_stay_lock_set_at: null,
    presence_stay_lock_release_condition: null, presence_stay_lock_created_by: null,
  });
  return {
    disposition: 'accepted',
    canonicalFields,
    committed_result: {
      resolved_current_location_id: resolved.resolved_current_location_id,
      resolved_current_location_name: resolved.resolved_current_location_name,
      resolved_location_type: resolved.resolved_location_type,
      resolved_presence_status: resolved.resolved_presence_status,
      resolved_source_reason: resolved.resolved_source_reason,
    },
  };
}

// ── INLINE RESOLVER (aligned with src/lib/locationResolutionEngine.js) ───────
function computeResolvedLocation(character, locationMap, etTime, activeStoryEventVenue = null) {
  // ── ACTIVE STORY EVENT VENUE AUTHORITY ──────────────────────────────────────
  // During a Story Event's active time window, the assigned venue is the
  // participating character's authoritative current location. This runs FIRST
  // — before hospitalization, incarceration, house arrest, sleep, work, school,
  // and home — so the venue overrides all of them for participants.
  // Non-participants get null (activeStoryEventVenue is null) and fall through
  // to normal resolution. Incarcerated/hospitalized participants are temporarily
  // at the venue; their status fields remain unchanged. After the event, this
  // check is skipped (null) and the resolver re-resolves normally.
  if (activeStoryEventVenue) {
    if (activeStoryEventVenue.isRabbitHole) {
      return {
        resolved_current_location_id: 'rabbit_hole',
        resolved_current_location_name: activeStoryEventVenue.venueName,
        resolved_location_type: 'rabbit_hole',
        resolved_presence_status: 'visiting',
        resolved_source_reason: 'story_event_venue',
      };
    } else {
      const _seVenueLoc = locationMap[activeStoryEventVenue.venueId];
      return {
        resolved_current_location_id: activeStoryEventVenue.venueId,
        resolved_current_location_name: _seVenueLoc?.name || activeStoryEventVenue.venueName || 'Story Event Venue',
        resolved_location_type: 'visit',
        resolved_presence_status: 'visiting',
        resolved_source_reason: 'story_event_venue',
      };
    }
  }

  // ── HOSPITALIZATION GUARD — preserve committed hospital state ──────────────
  // A hospitalized character is physically at the hospital. Schedule/visit/home
  // layers must NOT re-resolve them back to home, work, or school.
  if (character.resolved_presence_status === 'hospitalized') {
    return {
      resolved_current_location_id: character.resolved_current_location_id || null,
      resolved_current_location_name: character.resolved_current_location_name || 'Hospital',
      resolved_location_type: character.resolved_location_type || 'medical',
      resolved_presence_status: 'hospitalized',
      resolved_source_reason: character.resolved_source_reason || 'medical_emergency',
    };
  }

  // Incarceration lock
  if (character.is_jailed === true) {
    const facilityId = character.incarceration_facility_id || null;
    const facilityLoc = facilityId ? locationMap[facilityId] : null;
    const facilityName = facilityLoc?.name || character.incarceration_facility_name || 'Correctional Facility';
    return {
      resolved_current_location_id: facilityId || character.resolved_current_location_id || null,
      resolved_current_location_name: facilityName,
      resolved_location_type: 'incarcerated',
      resolved_presence_status: 'incarcerated',
      resolved_source_reason: 'incarceration_confinement_lock',
    };
  }

  // Institutional HOME lock — a jail/prison home is incarceration, a hospital home is a
  // patient stay, read from the authoritative HOME assignment itself.
  const _homeState = institutionalHomeState(character, locationMap);
  if (_homeState) {
    return {
      resolved_current_location_id: _homeState.locationId,
      resolved_current_location_name: _homeState.locationName,
      resolved_location_type: _homeState.locationType,
      resolved_presence_status: _homeState.presence,
      resolved_source_reason: _homeState.source,
    };
  }

  // House arrest lock
  if (character.house_arrest_active === true) {
    const haLocId = character.house_arrest_location_id || character.current_home_location_id || null;
    const haLoc = haLocId ? locationMap[haLocId] : null;
    const haName = haLoc?.name || 'Residence (House Arrest)';
    return {
      resolved_current_location_id: haLocId || character.resolved_current_location_id || null,
      resolved_current_location_name: haName,
      resolved_location_type: 'house_arrest',
      resolved_presence_status: 'house_arrest',
      resolved_source_reason: 'house_arrest_confinement_lock',
    };
  }

  // Sleep state lock — preserve committed sleep state BEFORE work/school
  // evaluation. Recompute reflects already-committed reality; it does not
  // independently manufacture a work/school transition from schedule evaluation.
  // If the character is committed as sleeping or napping, that reality is
  // preserved and work/school schedules are NOT evaluated here. A genuine work
  // or school obligation remains an authorized wake condition through the
  // existing obligation pathway (enforceCharacterWorkSchedule), which sends an
  // explicit at_work/at_school request through evaluateRequestedTransition —
  // NOT through this recompute. Sleep caps (6-8h), alarms, and wake boundaries
  // are handled by the dedicated automations (simulateActiveCharacterNeeds,
  // enforceWakeTimeBoundary, processScheduledCharacterAlarms) — NOT by this recompute.
  const sleepHomeId = resolveValidSleepLocationId(character, locationMap);
  const sleepHomeLoc = sleepHomeId ? locationMap[sleepHomeId] : null;
  const dbSleeping = character.resolved_presence_status === 'sleeping' || character.resolved_presence_status === 'napping';
  if (dbSleeping && sleepHomeId) {
    return {
      resolved_current_location_id: sleepHomeId,
      resolved_current_location_name: sleepHomeLoc?.name || character.resolved_current_location_name || 'Home',
      resolved_location_type: 'home',
      resolved_presence_status: character.resolved_presence_status,
      resolved_source_reason: 'energy_driven_sleep_preserved',
    };
  }

  // Work schedule — ordered evaluation matching enforceCharacterWorkSchedule.
  // Build ONE ordered employment sequence: primary first, then additional in
  // stored order. Each entry is linked or rabbit-hole. Evaluation proceeds in
  // this order so job priority follows the stored order — rabbit-hole jobs
  // never take artificial priority over linked jobs.
  const todayET = etTime.toISOString().slice(0, 10);
  const hasValidCallout = character.work_exception_status === 'called_out' && character.work_exception_date === todayET;
  // Vacation Mode suppresses work-schedule enforcement: the recompute never resolves
  // at_work from raw schedule fields. A shift that began before the user's own placement
  // does not re-claim the character — the obligation pathway remains that authority.
  const _shiftStartTodayMs = (() => {
    const starts = [];
    if (character.work_start_time) starts.push(character.work_start_time);
    const _primaryLoc = character.occupation_location_id ? locationMap[character.occupation_location_id] : null;
    const _locShiftStart = _primaryLoc?.worker_shifts?.[character.id]?.start;
    if (_locShiftStart) starts.push(_locShiftStart);
    const minutes = starts
      .map((t) => {
        const [h, m] = String(t).split(':').map(Number);
        return Number.isNaN(h) ? null : h * 60 + (m || 0);
      })
      .filter((n) => n != null)
      .sort((a, b) => a - b)[0];
    if (minutes == null) return null;
    const d = new Date(etTime);
    d.setHours(0, 0, 0, 0);
    return d.getTime() + minutes * 60000;
  })();
  const _userPlacementOverridesSchedule =
    _shiftStartTodayMs != null && userPlacementAfter(character, _shiftStartTodayMs);
  // Preserve the completed user placement exactly as committed (location, state
  // and its own source reason) so repeated recomputes — opening Chat, Right Now,
  // sending a message — cannot relabel it and then re-claim the character later.
  if (_userPlacementOverridesSchedule && character.resolved_current_location_id) {
    const _placedLoc = locationMap[character.resolved_current_location_id];
    return {
      resolved_current_location_id: character.resolved_current_location_id,
      resolved_current_location_name: _placedLoc?.name || character.resolved_current_location_name || null,
      resolved_location_type: character.resolved_location_type || 'visit',
      resolved_presence_status: character.resolved_presence_status || 'visiting',
      resolved_source_reason: character.resolved_source_reason,
    };
  }
  if (!hasValidCallout && character.vacation_mode !== true) {
    // Stale-location correction: for an explicitly configured rabbit-hole primary,
    // do NOT fall back to current_work_location_id — that field may be stale from
    // a previous linked occupation. For non-rabbit-hole legacy occupations, existing
    // behavior (including current_work_location_id fallback) remains unchanged.
    // Discriminator: saved location ID absent AND saved is_rabbit_hole flag explicitly true.
    // A saved name alone must not classify an occupation as a rabbit hole.
    // One Truth safeguard: the is_rabbit_hole flag is the authority for
    // rabbit-hole classification. A stale occupation_location_id from a
    // former linked job must NOT prevent the active rabbit-hole employment
    // from being recognized.
    const _isPrimaryRH = character.work_details?.is_rabbit_hole === true;
    const _primaryLocId = _isPrimaryRH
      ? null
      : (character.occupation_location_id || character.current_work_location_id || null);
    const _orderedJobs = [];
    if (_primaryLocId) {
      _orderedJobs.push({ type: 'linked', locId: _primaryLocId });
    } else if (_isPrimaryRH && character.work_start_time && character.work_end_time && Array.isArray(character.work_days)) {
      _orderedJobs.push({
        type: 'rabbit_hole',
        workplaceName: character.occupation_location_name,
        shift: { start: character.work_start_time, end: character.work_end_time, days: character.work_days },
      });
    }
    if (Array.isArray(character.additional_occupation_locations)) {
      for (const entry of character.additional_occupation_locations) {
        if (entry.location_id) {
          _orderedJobs.push({ type: 'linked', locId: entry.location_id });
        } else {
          const isRH = entry.is_rabbit_hole === true;
          if (isRH && entry.shift_start && entry.shift_end) {
            _orderedJobs.push({
              type: 'rabbit_hole',
              workplaceName: entry.location_name,
              shift: { start: entry.shift_start, end: entry.shift_end, days: entry.work_days || null },
            });
          }
        }
      }
    }
    for (const job of _orderedJobs) {
      if (job.type === 'linked') {
        const workLocation = locationMap[job.locId];
        if (!workLocation) continue;
        // A business inside this property governs its own access. A closed
        // business is never resolved as this character's workplace, and its
        // parent property's availability does not override its closing time.
        const _employerWorkplace = resolveEmployerWorkplace(character, workLocation);
        if (_employerWorkplace && !isWorkplaceOpenNow(_employerWorkplace, etTime)) {
          continue;
        }
        const locationShift = workLocation.worker_shifts?.[character.id];
        if (locationShift) {
          if (isOnShiftNow(locationShift, etTime, character.work_days)) {
            return { resolved_current_location_id: job.locId, resolved_current_location_name: workLocation.name || 'Work', resolved_location_type: 'work', resolved_presence_status: 'at_work', resolved_source_reason: 'work_schedule' };
          }
          continue;
        }
        if (isCharacterOnWorkSchedule(character, etTime)) {
          return { resolved_current_location_id: job.locId, resolved_current_location_name: workLocation.name || 'Work', resolved_location_type: 'work', resolved_presence_status: 'at_work', resolved_source_reason: 'work_schedule' };
        }
      } else {
        if (isOnShiftNow(job.shift, etTime)) {
          return { resolved_current_location_id: 'rabbit_hole', resolved_current_location_name: job.workplaceName || 'Work', resolved_location_type: 'rabbit_hole', resolved_presence_status: 'at_work', resolved_source_reason: 'work_schedule' };
        }
      }
    }
  }

  // School schedule — TIME-BOUND: only resolve at_school when the character is
  // actually within their school hours right now (authoritative Eastern Time).
  // A stale school lock has NO presence authority outside its schedule window,
  // exactly like the work schedule above. If the current time is past the
  // school end time, this block does NOT return at_school — the character
  // falls through to sleep/visit/home resolution instead.
  if (isCharacterOnSchoolSchedule(character, etTime, locationMap)) {
    const schoolLocation = locationMap[character.education_location_id];
    return {
      resolved_current_location_id: character.education_location_id,
      resolved_current_location_name: schoolLocation?.name || 'School',
      resolved_location_type: 'school',
      resolved_presence_status: 'at_school',
      resolved_source_reason: 'school_schedule',
    };
  }

  // Visiting / social-visit preservation (aligned with client-side Layer 3.5D)
  // A character placed at a non-home location by the system (autonomous
  // movement, scheduled relocation, user travel) must NOT be sent home by
  // the legacy recompute. The client-side resolveCharacterLocation preserves
  // these visits (Layer 3.5D); the authority must do the same so Chat/Text
  // see the same visiting location as Homepage/Travel. Without this layer,
  // the authority's recompute falls through to home base and undoes the
  // visit — the One Truth violation where Chat/Text show home while
  // Homepage/Travel show the visited location.
  const visitHomeId = character.current_home_location_id || character.home_location_id || null;
  const visitLocId = character.resolved_current_location_id || null;
  const visitIsAwayFromHome = visitLocId && visitHomeId && visitLocId !== visitHomeId;
  const visitIsSystemPlaced =
    character.presence_state === 'social_visit' ||
    character.resolved_presence_status === 'visiting' ||
    character.resolved_source_reason === 'autonomous_needs_driven' ||
    character.resolved_source_reason === 'autonomous_movement' ||
    character.resolved_source_reason === 'user_travel' ||
    character.resolved_source_reason === 'user_teleport' ||
    character.resolved_source_reason === 'user_teleport_rabbit_hole' ||
    character.resolved_source_reason === 'user_confirmed_commitment' ||
    character.resolved_source_reason === 'scheduled_user_confirmed_relocation' ||
    character.resolved_source_reason === 'social_visit_from_system';
  if (visitIsAwayFromHome && visitIsSystemPlaced) {
    const visitLocation = visitLocId ? locationMap[visitLocId] : null;
    if (visitLocation) {
      return {
        resolved_current_location_id: visitLocId,
        resolved_current_location_name: visitLocation.name || character.resolved_current_location_name || 'Visiting',
        resolved_location_type: 'visit',
        resolved_presence_status: character.resolved_presence_status || 'visiting',
        resolved_source_reason: character.resolved_source_reason || 'social_visit_from_system',
      };
    }
  }

  // ── INSIDE THE LOCATION THEY LIVE IN, BUT NOT AT THEIR OWN RESIDENCE ───────
  // A World resident standing in a clinic, restaurant or business inside that same World
  // is visiting it — not home. The World stays the parent location, the internal space is
  // where they physically are, and their own residence is simply where they are out from.
  const _internalSpaceVisit = resolveInternalSpaceVisit({ character, locationMap });
  if (_internalSpaceVisit) return _internalSpaceVisit;

  // ── RABBIT HOLE PRESERVATION (late) ────────────────────────────────────────
  // Runs after confinement, hospitalization, work, school, sleep and visits. A rabbit
  // hole is a valid canonical location. An active rabbit-hole shift wins over a stale
  // home/visit presence, and a stale at_work presence falls through once that shift ends.
  if (character.resolved_current_location_id === 'rabbit_hole' ||
      character.resolved_location_type === 'rabbit_hole') {
    // 1. Active rabbit hole work shift → return the complete work tuple atomically
    const _activeRHWorkplace = _findActiveRabbitHoleWorkShift(character, etTime);
    if (_activeRHWorkplace) {
      return {
        resolved_current_location_id: 'rabbit_hole',
        resolved_current_location_name: _activeRHWorkplace,
        resolved_location_type: 'rabbit_hole',
        resolved_presence_status: 'at_work',
        resolved_source_reason: 'work_schedule',
      };
    }
    // 2. Stale 'at_work' or 'home' at a rabbit hole with no active shift →
    //    do NOT preserve; fall through to home/visit resolution below.
    const _stalePresence = character.resolved_presence_status;
    if (_stalePresence !== 'at_work' && _stalePresence !== 'home') {
      // 3. Legitimate non-work rabbit hole → preserve actual presence
      return {
        resolved_current_location_id: 'rabbit_hole',
        resolved_current_location_name: character.resolved_current_location_name || 'Off-screen',
        resolved_location_type: character.resolved_location_type || 'rabbit_hole',
        resolved_presence_status: _stalePresence || 'visiting',
        resolved_source_reason: character.resolved_source_reason || 'rabbit_hole',
      };
    }
    // Fall through — stale 'at_work' or 'home' will be resolved by home base below
  }

  // ── VACATION MODE HOME BASE AUTHORITY ──────────────────────────────────────
  // When Vacation Mode is ON:
  //   - If a Vacation Home is designated, use it as the home base fallback.
  //   - If vacation_location_ids is non-empty and the permanent home is NOT in
  //     that set, the permanent home is NOT an eligible autonomous destination.
  //     Use the Vacation Home if set; otherwise preserve the current location
  //     (if it's a valid vacation location) rather than forcing the permanent home.
  //   - If vacation_location_ids is empty, the permanent home remains eligible
  //     (no restriction applied — Vacation Mode only suppresses work/school).
  // The permanent home (current_home_location_id) is never overwritten.
  if (character.vacation_mode === true) {
    // Vacation Home designated — use it as the home base
    if (character.vacation_home_location_id && locationMap[character.vacation_home_location_id]) {
      const vacHome = locationMap[character.vacation_home_location_id];
      return {
        resolved_current_location_id: character.vacation_home_location_id,
        resolved_current_location_name: vacHome.name || 'Vacation Home',
        resolved_location_type: 'home',
        resolved_presence_status: 'home',
        resolved_source_reason: 'vacation_home_base',
      };
    }
    // No Vacation Home — check if permanent home is eligible
    const vacIds = Array.isArray(character.vacation_location_ids) ? character.vacation_location_ids : [];
    const permanentHomeId = character.current_home_location_id || character.home_location_id || null;
    const permanentHomeEligible = vacIds.length === 0 || (permanentHomeId && vacIds.includes(permanentHomeId));
    if (permanentHomeEligible && permanentHomeId) {
      const homeLocation = locationMap[permanentHomeId];
      return {
        resolved_current_location_id: permanentHomeId,
        resolved_current_location_name: homeLocation?.name || 'Home',
        resolved_location_type: 'home',
        resolved_presence_status: 'home',
        resolved_source_reason: 'fallback_to_home_base',
      };
    }
    // Permanent home not eligible — preserve current location if it's a vacation location
    const curLocId = character.resolved_current_location_id || null;
    if (curLocId && vacIds.includes(curLocId)) {
      const curLoc = locationMap[curLocId];
      return {
        resolved_current_location_id: curLocId,
        resolved_current_location_name: curLoc?.name || character.resolved_current_location_name || 'Visiting',
        resolved_location_type: 'visit',
        resolved_presence_status: character.resolved_presence_status || 'visiting',
        resolved_source_reason: 'vacation_location_preserved',
      };
    }
    // No eligible home or vacation location — return current state
    return {
      resolved_current_location_id: curLocId || null,
      resolved_current_location_name: character.resolved_current_location_name || 'Off-screen',
      resolved_location_type: character.resolved_location_type || 'home',
      resolved_presence_status: character.resolved_presence_status || 'home',
      resolved_source_reason: 'vacation_no_eligible_home',
    };
  }

  // Home base fallback (normal — Vacation Mode OFF)
  const resolvedHomeId = character.current_home_location_id || character.home_location_id || null;
  if (resolvedHomeId) {
    const homeLocation = locationMap[resolvedHomeId];
    return {
      resolved_current_location_id: resolvedHomeId,
      resolved_current_location_name: homeLocation?.name || 'Home',
      resolved_location_type: 'home',
      resolved_presence_status: 'home',
      resolved_source_reason: 'fallback_to_home_base',
    };
  }

  // NO RESIDENCE RESOLVED. A patient standing in the facility treating them stays a patient —
  // a medical facility is nobody's home. See noHomeFallback.ts.
  return resolveNoHomeFallback(character, locationMap);
}

function buildStoredState(character) {
  return {
    resolved_current_location_id: character.resolved_current_location_id || null,
    resolved_current_location_name: character.resolved_current_location_name || null,
    resolved_location_type: character.resolved_location_type || null,
    resolved_presence_status: character.resolved_presence_status || null,
    resolved_source_reason: character.resolved_source_reason || null,
  };
}

function hasChanged(resolved, stored) {
  return (
    resolved.resolved_current_location_id !== stored.resolved_current_location_id ||
    resolved.resolved_current_location_name !== stored.resolved_current_location_name ||
    resolved.resolved_location_type !== stored.resolved_location_type ||
    resolved.resolved_presence_status !== stored.resolved_presence_status ||
    resolved.resolved_source_reason !== stored.resolved_source_reason
  );
}

// ── CURRENT SITUATION REFLECTION ─────────────────────────────────────────────
// Derives a human-readable current_situation string from the committed result.
// This is a REFLECTION of the committed reality (state/action + location), not
// a new authority. The committed result already holds the authoritative state
// and location; this function merely combines them for human readability.
//   state/action = resolved_presence_status (sleeping, at_work, home, etc.)
//   location     = resolved_current_location_name (Home, Agency, etc.)
// The distinction between location and state/action is preserved: "Sleeping at
// home" means sleeping=state/action and home=location — not that sleeping is a
// location or home is a state.
function buildCurrentSituation(committed) {
  const status = committed.resolved_presence_status || 'home';
  // The readable reflection names the establishment the person is actually in when the
  // commit carries one — the property stays the location identity underneath.
  const locName = committed.resolved_workplace_name || committed.resolved_current_location_name || '';
  const stateMap = {
    sleeping: 'Sleeping',
    napping: 'Napping',
    passed_out: 'Passed out',
    at_work: 'Working',
    at_school: 'At school',
    hospitalized: 'Hospitalized',
    incarcerated: 'Incarcerated',
    house_arrest: 'Under house arrest',
    visiting: 'Visiting',
    home: 'Home',
    traveling: 'Traveling',
    confined: 'Confined',
    rabbit_hole: 'Off-screen',
  };
  const state = stateMap[status] || status;
  if (!locName) return state;
  return `${state} at ${locName}`;
}

// ── COMPATIBILITY/INTEGRITY VALIDATION ───────────────────────────────────────
// Applies existing validation logic from src/lib/presenceEnforcementEngine.js
// before commitment. Rejects transitions that violate system integrity.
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
// applyVacationResidenceAuthority and validateTransition live in ./presenceGuards.ts

// ═══════════════════════════════════════════════════════════════════════════
// MAIN HANDLER
// ═══════════════════════════════════════════════════════════════════════════
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(() => null);

    let payload = {};
    try { payload = await req.json(); } catch (_) { /* no body */ }

    const { character_id, owner_email } = payload;

    // ── AUTH: user-scoped or service-role with owner_email override ────────────
    if (!user && !owner_email) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const effectiveOwnerEmail = owner_email || user?.email;
    if (user && owner_email && owner_email !== user.email) {
      // Service-role call with explicit owner_email — allowed for automation callers
      // that pass owner_email to scope to the correct account.
    }

    if (!character_id) {
      return Response.json({ error: 'character_id required' }, { status: 400 });
    }

    // ── LOAD CHARACTER ─────────────────────────────────────────────────────────
    let characters = [];
    if (user) {
      characters = await base44.entities.Character.filter({ id: character_id, owner_email: effectiveOwnerEmail });
    }
    if (!characters || characters.length === 0) {
      characters = await base44.asServiceRole.entities.Character.filter({ id: character_id, owner_email: effectiveOwnerEmail });
    }
    if ((!characters || characters.length === 0) && payload.requested_authority === 'GovernmentVenueAttendance') {
      // A summoned participant is resolved by their own record ID. The summons is the
      // authorization, so attendance never depends on which account the caller is
      // scoped to — a juror or witness who belongs to another account still appears.
      try {
        const byId = await base44.asServiceRole.entities.Character.filter({ id: character_id });
        characters = byId || [];
      } catch (_) { /* falls through to the refusal below */ }
    }
    if (!characters || characters.length === 0) {
      return Response.json({ error: 'Character not found (deploy probe v3)', character_id }, { status: 404 });
    }
    const character = characters[0];

    // DECEASED — presence cannot be assigned to a dead character. No scene, visit,
    // work shift, or presence system may place them anywhere as a living person.
    if (character.life_status === 'deceased' || character.status === 'deceased') {
      return Response.json({
        success: false,
        refused: true,
        character_id,
        reason: 'deceased',
        error: `${character.name} is deceased — presence is no longer applicable.`,
      }, { status: 409 });
    }

    // ── LOAD LOCATIONS ─────────────────────────────────────────────────────────
    // A retrieval failure is a FAILURE, not an absence of places. It is retried once and
    // still recorded, so a rate-limited load can never be reported as a verdict that the
    // destination is out of scope — which callers and people read as "you may not go there".
    let locations = [];
    let locationLoadFailed = false;
    for (let _attempt = 0; _attempt < 2 && locations.length === 0; _attempt += 1) {
      try {
        locations = await base44.asServiceRole.entities.LocationReference.filter({ owner_email: effectiveOwnerEmail });
        locationLoadFailed = false;
      } catch (_) {
        locationLoadFailed = true;
        await new Promise((r) => setTimeout(r, 400));
      }
    }
    const locationMap = {};
    for (const loc of locations) locationMap[loc.id] = loc;

    // ── SHARED LOCATIONS (any owner) ───────────────────────────────────────────
    // A World, hotel or venue shared with this account is reachable everywhere in
    // the app — Travel, Scenes, Who's Here and the homepage all read it — so the
    // presence authority must read it too. Without it, a character staying in a
    // shared World resolved to their permanent home, and every narrative, card and
    // geotag described a place they had already left. Same query the rest of the
    // app uses (fetchAllLocationsForUser Query 2: scope === 'shared').
    try {
      const sharedLocs = await base44.asServiceRole.entities.LocationReference.filter(
        { scope: 'shared' },
        '-created_date',
        200
      );
      for (const loc of sharedLocs || []) {
        if (!locationMap[loc.id]) locationMap[loc.id] = loc;
      }
    } catch (e) {
      console.warn(`[enforceCharacterLocationPresence] shared location load failed (non-blocking): ${e.message}`);
    }

    // ── ADMIN-SHARED MEDICAL LOCATIONS (hospitalization fallback) ──────────────
    // Admin-shared medical-category locations (scope: 'shared', created_by_role:
    // 'admin') are eligible hospitalization destinations — same shared-location
    // access pattern as fetchAllLocationsForUser Query 2. When the account has no
    // own medical-category location, load admin-shared medical locations so the
    // hospitalization handler can fall back to an admin-shared hospital. Own
    // locations take priority (loaded first; the hospitalization category scan
    // finds them first by insertion order).
    //
    // ACCOUNT ISOLATION PRESERVED: Shared locations are NOT Gathering Rooms. A
    // character hospitalized at a shared hospital gets permission to USE the
    // place — not access to characters from other accounts. Co-presence
    // resolution (buildCanonicalCharacterContext) remains owner-scoped
    // (Character.filter({ owner_email })), so a character at a shared hospital
    // never discovers characters from other accounts. Shared location =
    // permission to use the place, not permission to share characters.
    const hasOwnMedical = Object.values(locationMap).some(l => (l.category || '').toLowerCase() === 'medical');
    if (!hasOwnMedical) {
      try {
        const sharedLocs = await base44.asServiceRole.entities.LocationReference.filter(
          { scope: 'shared', created_by_role: 'admin' },
          '-created_date',
          100
        );
        for (const loc of sharedLocs) {
          if ((loc.category || '').toLowerCase() === 'medical' && !locationMap[loc.id]) {
            locationMap[loc.id] = loc;
          }
        }
      } catch (_) { /* non-blocking — hospitalization will reject if no medical found */ }
    }

    // ── REQUESTED DESTINATION ──────────────────────────────────────────────────
    // A World is one location among others and an ordinary place stands on its own:
    // neither contains the rest of the world. A destination this account can already
    // reach — a location shared with it, or its own record — is loaded by ID, so travel
    // is never refused merely for not being in this account's own list. A court summons
    // authorizes its venue unconditionally; a place private to another account stays out.
    const _courtDestId = payload.requested_location_id;
    if (_courtDestId && !locationMap[_courtDestId]) {
      try {
        const rows = await base44.asServiceRole.entities.LocationReference.filter({ id: _courtDestId });
        const destRow = rows?.[0] || null;
        const _reachable = !!destRow && (payload.requested_authority === 'GovernmentVenueAttendance' || destRow.scope === 'shared' || destRow.owner_email === effectiveOwnerEmail);
        if (_reachable) locationMap[_courtDestId] = destRow;
      } catch (_) { /* the request's own name is used as the fallback */ }
    }

    // ── THE PLACE THE CHARACTER IS ALREADY IN ──────────────────────────────────
    // A committed presence names its own location, and that place is loaded by ID when
    // the lists above did not include it. An incomplete list is never evidence that a
    // place does not exist: without this, a character standing somewhere outside the
    // loaded page — a shared transportation terminal, a venue beyond the newest shared
    // records — was re-resolved as though their location were unknown, and the default
    // home base replaced a movement that had already been legitimately committed.
    await loadCommittedPresenceLocations({
      base44, character, locationMap, ownerEmail: effectiveOwnerEmail,
    });

    // ── EASTERN TIME (authoritative — America/New_York) ───────────────────────
    // Intl.DateTimeFormat with timeZone: 'America/New_York' extracts the actual
    // Eastern date/time components. The toLocaleString trick is unreliable in this
    // runtime (it returns UTC-formatted strings without converting); formatToParts
    // is the robust path. The resulting Date is constructed via Date.UTC so its
    // UTC components equal the Eastern components — getHours()/getDay() in this
    // runtime then return the Eastern hour/day for schedule evaluation.
    // Do NOT manually subtract a UTC offset — Eastern Time shifts between EST/EDT.
    const _etParts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hour12: false,
    }).formatToParts(new Date());
    const _etMap = {};
    for (const p of _etParts) _etMap[p.type] = p.value;
    const etTime = new Date(Date.UTC(
      parseInt(_etMap.year, 10),
      parseInt(_etMap.month, 10) - 1,
      parseInt(_etMap.day, 10),
      parseInt(_etMap.hour, 10) % 24,
      parseInt(_etMap.minute, 10),
      parseInt(_etMap.second, 10),
    ));

    // ── MANDATORY COURT APPEARANCE — committed ahead of every travel gate ──────
    const _courtAppearance = await commitCourtAttendance({
      base44, characterId: character_id, payload, locationMap, etTime, ownerEmail: effectiveOwnerEmail,
    });
    if (_courtAppearance) return Response.json(_courtAppearance);

    // ── ACTIVE STORY EVENT VENUE ──────────────────────────────────────────────
    // Fetch the active Story Event venue for this character (if any). During
    // the active window, the venue is the authoritative current location and
    // overrides work/school/home in both the request handler and the recompute
    // path. Only active_created_character participates in Story Events.
    let activeStoryEventVenue = null;
    try {
      activeStoryEventVenue = await findActiveStoryEventVenue(base44, character_id, etTime);
    } catch (_) { /* non-blocking */ }

    // ── EVALUATE REQUESTED TRANSITION ──────────────────────────────────────────
    const evaluation = evaluateRequestedTransition(character, locationMap, payload, etTime, activeStoryEventVenue, locationLoadFailed);
    const { disposition, canonicalFields, committed_result, reason, must_resubmit_sleep } = evaluation;

    // ── NO CHANGE — return immediately ─────────────────────────────────────────
    if (disposition === 'no_change' || disposition === 'deferred' || disposition === 'rejected' || disposition === 'no_longer_applicable') {
      return Response.json({
        disposition,
        character_id,
        owner_email: effectiveOwnerEmail,
        reason: reason || (disposition === 'no_change' ? 'no_transition_required' : (disposition === 'no_longer_applicable' ? 'requested_transition_no_longer_applicable' : 'request_not_committed')),
        committed_result: null,
      });
    }

    // ── VALIDATE BEFORE COMMIT ─────────────────────────────────────────────────
    const validation = validateTransition(character, canonicalFields, locationMap);
    if (!validation.valid) {
      return Response.json({
        disposition: 'rejected',
        character_id,
        owner_email: effectiveOwnerEmail,
        reason: validation.reason,
        committed_result: null,
      });
    }

    // ── COMMIT ONE COHERENT CANONICAL UPDATE ──────────────────────────────────
    // Only canonical fields that must change for this resolved transition.
    // Callers may continue writing noncanonical fields they already own.
    // current_situation is updated from the same committed result — it receives
    // the established truth as a readable reflection, not as a new authority.
    // The permanent residence is never committed while a Vacation Home is designated —
    // whatever pathway produced this transition.
    const _vacationCorrected = applyVacationResidenceAuthority(character, canonicalFields, locationMap);
    Object.assign(canonicalFields, _vacationCorrected);
    if (committed_result) {
      Object.assign(committed_result, {
        resolved_current_location_id: _vacationCorrected.resolved_current_location_id,
        resolved_current_location_name: _vacationCorrected.resolved_current_location_name,
        resolved_location_type: _vacationCorrected.resolved_location_type,
        resolved_presence_status: _vacationCorrected.resolved_presence_status,
        resolved_source_reason: _vacationCorrected.resolved_source_reason,
      });
    }
    // ── THE SPACE THIS COMMIT OCCUPIES ────────────────────────────────────────
    // A commit to a DIFFERENT place leaves the previous place's space behind — nobody keeps
    // a rooftop of a place they are no longer in. A commit inside the SAME place keeps the
    // space the person is actually standing in, so a scene exit, a rest or a status change
    // never collapses a specific internal destination back to the property itself. A caller
    // that knows the exact space (an arrival into a suite, a business, a communal space)
    // states it, and it is recorded as part of the movement.
    const _committedLocId = canonicalFields.resolved_current_location_id || null;
    // A RESOLVER THAT NAMED THE SPACE HAS NAMED THE DESTINATION. An internal move into the
    // residence inside a property, and a discharge into the accommodation the property
    // assigns, both state the exact space in the fields they resolve — that space is part of
    // the movement and must be committed with it, not discarded as if no space were known.
    const _requestedSpaceId = payload.requested_space_id || canonicalFields.presence_space_id || null;
    if (_requestedSpaceId) {
      canonicalFields.presence_space_id = _requestedSpaceId;
      canonicalFields.presence_space_name = payload.requested_space_name || canonicalFields.presence_space_name || null;
      canonicalFields.presence_space_location_id = _committedLocId;
    } else if (payload.requested_clear_space === true || character.presence_space_location_id !== _committedLocId) {
      // Returning to their own residence inside the same World is still a move: the space
      // they were standing in is released, so the residence they actually live in applies.
      canonicalFields.presence_space_id = null;
      canonicalFields.presence_space_name = null;
      canonicalFields.presence_space_location_id = null;
    }

    const updatePayload = { ...canonicalFields };
    if (committed_result) {
      updatePayload.current_situation = buildCurrentSituation(committed_result);
    }
    await base44.asServiceRole.entities.Character.update(character_id, updatePayload);

    // A patient or inmate the facility has taken in also gets the space that facility
    // provides: the existing patient room or cell assignment, from the same
    // residential_units Travel, Who's Here and Scenes already read. Non-blocking — the
    // presence commit above stands whatever happens to the accommodation.
    if (['hospitalized', 'incarcerated', 'confined'].includes(updatePayload.resolved_presence_status)) {
      try {
        await base44.asServiceRole.functions.invoke('autoAssignFacilityUnit', { character_id });
      } catch (unitErr) {
        console.warn(`[enforceCharacterLocationPresence] room/cell assignment failed (non-blocking): ${unitErr.message}`);
      }
    }

    // ── THE INSTITUTION TELLS ONE PERSON ──────────────────────────────────────
    // A stay that has just been committed is the institution's own event, so the hospital,
    // jail or prison sends its one informational World Phone message here — through the
    // existing World Phone, with the institution itself as the sender and no employee
    // involved. Non-blocking. It fires on ENTERING care only, and it states which stay it
    // belongs to, so repeated processing of that same stay announces nothing again while a
    // later, separate admission is its own occurrence. Whether the person in care can
    // communicate is irrelevant to this.
    const _enteringCare = ['hospitalized', 'incarcerated'].includes(updatePayload.resolved_presence_status)
      && character.resolved_presence_status !== updatePayload.resolved_presence_status;
    if (_enteringCare) {
      try {
        await base44.asServiceRole.functions.invoke('sendInstitutionalNotification', {
          character_id,
          institution_location_id: updatePayload.resolved_current_location_id
            || character.incarceration_facility_id
            || character.resolved_current_location_id,
          occurrence_type: updatePayload.resolved_presence_status === 'hospitalized' ? 'hospitalization' : 'incarceration',
          stay_started_at: updatePayload.resolved_presence_status === 'incarcerated'
            ? (updatePayload.jailed_at || character.jailed_at || new Date().toISOString())
            : new Date().toISOString(),
        });
      } catch (noticeErr) {
        console.warn(`[enforceCharacterLocationPresence] institutional notification failed (non-blocking): ${noticeErr.message}`);
      }
    }

    // A DISCHARGED PATIENT IS NO LONGER IN THAT ROOM. The commit above placed them at their
    // residence, so the patient accommodation their admission held is released here — one
    // person is never at once an active occupant of a hospital room and at home. Only their
    // own occupancy is removed; the room, its other occupants and every residence stay as
    // they were. A rejected discharge never reaches this point. Non-blocking.
    try {
      const _releasedRoom = await releaseFormerPatientRoom(base44, character, updatePayload);
      if (_releasedRoom) {
        console.log(`[enforceCharacterLocationPresence] former patient room released: ${_releasedRoom.unit_ids.join(', ')}`);
      }
    } catch (releaseErr) {
      console.warn(`[enforceCharacterLocationPresence] patient room release failed (non-blocking): ${releaseErr.message}`);
    }

    // ── OBLIGATED TRANSITION NARRATIVE EMISSION ────────────────────────────────
    // Emit an authoritative narrative record for obligated life-state transitions
    // (work, school, hospitalization, return-home) directly at the sole canonical
    // commit point. Only for active_created_character types. Non-blocking —
    // narrative failures do not prevent the committed result from returning.
    // Idempotent by design: only fires on disposition='accepted' with an actual
    // state transition (oldStatus != newStatus). Repeated evaluations of an
    // already-committed state return 'no_change' and never reach this code.
    if (character.character_type === 'active_created_character' && committed_result) {
      let obligatedNarrated = false;
      try {
        obligatedNarrated = (await emitObligatedTransitionNarrative(base44, character, committed_result, effectiveOwnerEmail, etTime)) === true;
      } catch (narrErr) {
        console.warn(`[enforceCharacterLocationPresence] Narrative emission failed (non-blocking): ${narrErr.message}`);
      }
      // ── LOCATION-TRANSITION NARRATIVE ─────────────────────────────────────────
      // Not requested from here. A request started after this response is returned is
      // discarded together with the request that started it, so an emission begun here
      // never ran — the committed move produced no narrative at all. The emission belongs
      // to the committed change itself, so it is made by the "Location Transition
      // Narrative — Entity Trigger" workflow, which fires on this same write of
      // resolved_current_location_id and runs independently of this response.
      void obligatedNarrated;
    }

    // ── RETURN EXACT COMMITTED RESULT AND DISPOSITION ──────────────────────────
    return Response.json({
      disposition,
      character_id,
      owner_email: effectiveOwnerEmail,
      committed_result,
      must_resubmit_sleep: must_resubmit_sleep || false,
      timestamp: new Date().toISOString(),
    });

  } catch (error) {
    console.error('enforceCharacterLocationPresence error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});