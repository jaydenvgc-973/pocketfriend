import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';

// The stay-lock validator, the shared time helper and the effective home live in one place.
import { validateStayLock, toMin, getEffectiveHomeId } from './movementGuards.ts';

// Where a character actually goes when no built location can serve them — a contextual
// rabbit-hole destination named from their own life, never from a list of allowed places.
// The same naming serves the life they pursue with no need outstanding: a routine is not
// a deficiency.
import { chooseContextualRabbitHole, chooseEstablishedOuting, resetContextualNamingBudget } from './contextualDestination.ts';
import { writeCharacterToDestination } from './destinationCommit.ts';

/**
 * DESTINATION ELIGIBILITY — one rule, used by selection and by presence.
 *
 * A Destination belongs to the people who actually live there and to those legitimately
 * staying there. Being SHAPED like a World is not a residence: that reading treated a
 * Destination World as lived-in for every character, so an ordinary need could select one
 * because of a beach, a restaurant or a clinic inside it. Residency is this character's own
 * established link, and every internal establishment inherits the parent's restriction.
 * A World that is not a Destination never reaches this test at all.
 */
function characterLivesIn(char, loc) {
  if (!char || !loc) return false;
  if (loc.id === char.current_home_location_id || loc.id === char.vacation_home_location_id) return true;
  if ((loc.resident_character_ids || []).includes(char.id)) return true;
  if ((loc.residential_units || []).some(u => (u.occupant_character_ids || []).includes(char.id))) return true;
  return (loc.environments || []).some(e => (e.occupant_character_ids || []).includes(char.id));
}

// The ordinary length of a visit — three hours from the arrival that actually happened.
// It holds back only optional movement; every need, obligation and direction still moves them.
import { atOwnHome, withinDefaultVisit } from './visitDuration.ts';

// Which clock a person's own day is read by — their World's World Time, their account's
// Application Time, or Eastern Time. The established authorities, read once per run.
import { loadTimeAuthorities, characterClock } from './timeAuthority.ts';

// The established urgency scale and per-need place evaluation, shared from one definition.
import { urgencyLevel, highestUrgencyEntry, satisfactionQuality, needsAtLeast } from './needsEvaluation.ts';

let _timeAuthorities = null;

// The household and financial facts this loop scores with.
import { preloadHouseholdAndFinancial } from './householdContext.ts';

// ── FINANCIAL CONSEQUENCE TRIGGER ───────────────────────────────────────────────
async function triggerSpendingForDestination(base44, char, destLocId, destLocName, destCategory, sourceReason, needType, options = {}) {
  try {
    const payload = {
      character_id:              char.id,
      owner_email:               char.owner_email,
      destination_location_id:   destLocId,
      destination_location_name: destLocName,
      destination_category:      destCategory || '',
      home_location_id:          char.current_home_location_id || '',
      arrival_reason:            sourceReason || '',
      source_of_move:            'system',
      resolved_source_reason:    sourceReason || '',
      travel_reason:             sourceReason || '',
      need_type:                 needType || '',
      // An establishment INSIDE a place (a restaurant in a World or a resort) is named by its
      // own venue, so a meal there is a meal out — never a home arrival and never "at work",
      // even though the venue and the person's residence share the property's id.
      destination_internal_venue: options.internalVenue === true ? { name: destLocName } : null,
      characterData:             char,
    };
    // Use invoke and wait for the result to log it
    const result = await base44.asServiceRole.functions.invoke('processCharacterFoodAndDrinkSpending', payload);
    console.log(`[triggerSpending] char=${char.name} dest=${destLocName} result: ${JSON.stringify(result.data)}`);

  } catch (err) {
    console.error(`[triggerSpending] FAILED for ${char.name} at ${destLocName}: ${err.message}`);
  }
}

// Whether a place is open right now — one definition, shared (see locationHours.ts).
import { isLocationOpen, toMinutes } from './locationHours.ts';
import { bestInternalSpace, effectivePlaceView, applyInternalArrival } from './internalSpaces.ts';
import { isMovementEligible } from './eligibility.ts';
import { hasExplicitActivityVisit } from './explicitVisit.ts';

// The benefit of a trip actually made for a Health need — applied at the arrival itself.
import { applyHealthArrivalBenefit } from './healthArrivalBenefit.ts';

// ── PROTECTED ARRIVAL COMMITMENT PREDICATE (read-only) ──────────────────────
// Whether an authoritative promised-arrival commitment protects this character from
// non-emergency autonomous relocation. No movement, no commitment writes, no status
// transitions. confirmMovementCommitment writes both the CharacterCommitment and the
// character's pending_scheduled_relocation_at / next_location_id; processScheduledRelocations
// owns and clears those pending fields, and that registration IS the lifecycle — no
// invented timer is added. Active pending arrival protects while the window is open
// (now >= expected_arrival_time - window minutes); a cleared registration stops
// protecting. A fulfilled arrival protects while the character is at the destination.
// Work/school authority is not re-evaluated here. Timestamps are validated (NaN
// rejected); query failures are logged and treated as "no protection found".
// Whether THIS visit's duration was already stated lives in explicitVisit.ts — the visit it
// belongs to is decided from the arrival that actually happened, never from a record count.

// One query per RUN, not one per character. The same arrival commitments were being fetched
// again for every eligible character, and that repeated volume is what drove the run into
// rate limiting. The rows are the same rows; only the number of requests changes.
let _arrivalCommitmentsForRun = null;

async function getProtectedArrivalCommitment(base44, char) {
  if (!char?.id || !char?.owner_email) return null;
  let cs = null;
  try {
    if (_arrivalCommitmentsForRun === null) {
      _arrivalCommitmentsForRun = await base44.asServiceRole.entities.CharacterCommitment.filter(
        { commitment_type: 'arrival' }, '-created_at', 500
      );
    }
    cs = (_arrivalCommitmentsForRun || [])
      .filter(c => c.character_id === char.id && c.owner_email === char.owner_email)
      .slice(0, 50);
  } catch (qErr) {
    console.error(`[autonomousMovement] ${char.name}: arrival-commitment query FAILED — protection not evaluated: ${qErr.message}`);
    return null;
  }
  if (!cs?.length) return null;
  const nowMs = Date.now();
  for (const c of cs) {
    if (c?.interruptible !== false || !c?.destination_location_id) continue;

    // ── ACTIVE PENDING ARRIVAL ──
    if (c.status === 'active') {
      if (!c.expected_arrival_time) continue;
      const etaMs = new Date(c.expected_arrival_time).getTime();
      if (!Number.isFinite(etaMs)) continue;

      // Active protection exists only while backed by the character's authoritative
      // pending-relocation registration (owned/cleared by processScheduledRelocations).
      const pendingAt = char.pending_scheduled_relocation_at;
      if (!pendingAt) continue;
      const pendingMs = new Date(pendingAt).getTime();
      if (!Number.isFinite(pendingMs)) continue;

      // Pending registration and commitment must target the same instant and place.
      if (pendingMs !== etaMs) continue;
      if (char.next_location_id !== c.destination_location_id) continue;

      const wMin = c.expected_arrival_window_minutes ?? 15;
      if (nowMs >= etaMs - wMin * 60000) return c;
    }

    // ── FULFILLED ARRIVAL ──
    if (c.status === 'arrived' && c.destination_location_id === char.resolved_current_location_id) return c;
  }
  return null;
}

/**
 * AUTONOMOUS CHARACTER MOVEMENT — NEEDS-DRIVEN
 * Runs every 30 minutes: evaluates each active_created_character's raw needs and
 * moves them to the best available location.
 * THRESHOLDS (internal urgency, NOT UI labels): >70 optional (25% chance),
 * 50–70 awareness (50%), <50 URGENT mandatory, <25 HIGH, <10 EMERGENCY.
 * Below 50 the system MUST attempt movement or prove a blocking reason; silent
 * skipping at < 50 is a SYSTEM FAILURE.
 * OWNER_EMAIL ISOLATION: a character may only move where destination.owner_email
 * matches their own.
 */

// sleep_start_time and wake_up_time are METADATA only. Sleep onset is driven by
// energy levels; wake is driven by energy recovery and real obligations.

// ── CURRENT-LOCATION SATISFACTION CHECK ───────────────────────────────────────
// Returns true if the character's urgent need can be satisfied at their current
// location without requiring travel.
//
// IMPORTANT: "can satisfy here" does NOT mean "must stay here."
// It is a factor in the stay-vs-travel decision, not a hard block.
//
// Rules:
//   hunger → can eat at home, at a food_drink/grocery location, or at work with food
//   energy → can rest at home
//   social → can text/call or interact with people at current location
//   hygiene → can shower/groom at home or gym with showers
//   comfort → can improve comfort at home (rest, change rooms, sit)
//   health/mental → may require specific venues
// ── REPAIRED: satisfactionQuality evaluates ALL urgent needs, not just top ──
// Returns { quality: 'fully'|'partially'|'weakly'|'not', detail, per_need }
// "fully" = need is well-handled here
// "partially" = somewhat handled but not ideal
// "weakly" = possible but not great (text/call for critical social)
// "not" = cannot satisfy here
// NOTE: This is a FACTOR in stay-vs-travel, NOT a hard block.
// ── STAY-VS-TRAVEL WEIGHTED DECISION ──────────────────────────────────────────
// When the character CAN satisfy their top need at their current location,
// this computes a probability of staying. It considers:
//   1. How many needs are urgent (more urgent needs = more likely to travel)
//   2. Personality (homebodies stay more, social characters travel more)
//   3. Combined pressures (hunger + social = dining out more attractive than eating at home)
//   4. Time of day (evening social hours make travel more likely)
//
// Returns a stay probability (0.0 to 1.0). The caller flips a weighted coin.
// ── REPAIRED: computeStayProbability uses satisfaction QUALITY and EXACT VALUES ──
// satQuality comes from satisfactionQuality() — per-need quality levels.
// Severity pressure only applies for needs NOT fully satisfied at current location.
function computeStayProbability(char, vals, currentLoc, nowET, satQuality) {
  const cat = (currentLoc?.category || '').toLowerCase();
  const hour = nowET.getHours();
  const isEvening = hour >= 17 && hour < 23;
  const isLate = hour >= 22 || hour < 5;
  // Each need is measured on its own scale: a pressing hygiene concern and a pressing mental
  // concern are not the same pressure, and neither is read from the other's number.
  const urgentNeeds = Object.entries(vals).filter(([k, v]) => urgencyLevel(v, k) >= 2);
  const urgentKeys = urgentNeeds.map(([k]) => k);
  const urgentCount = urgentNeeds.length;

  let stayProb = 0.55;

  // ── SATISFACTION QUALITY WEIGHT ────────────────────────────────────────
  if (satQuality) {
    if (satQuality.quality === 'fully')  stayProb += 0.25;
    if (satQuality.quality === 'partially') stayProb += 0.05;
    if (satQuality.quality === 'weakly') stayProb -= 0.25;
    if (satQuality.quality === 'not')    stayProb -= 0.40;
  }

  // ── LOCATION BASE ──────────────────────────────────────────────────────
  if (cat === 'home') {
    stayProb += 0.08; // reduced from 0.20 — home shouldn't dominate weakly satisfied needs
    if (char.trait_night_owl === false && char.trait_risk_taker === false) stayProb += 0.05;
  }

  // ── NEED SEVERITY — only penalize for needs NOT fully satisfied here ─────
  const perNeedQuality = {};
  if (satQuality && satQuality.per_need) {
    for (const pn of satQuality.per_need) perNeedQuality[pn.key] = pn.quality;
  }
  for (const [key, val] of urgentNeeds) {
    const curSatisfied = perNeedQuality[key] || 'not';
    if (curSatisfied === 'fully') continue; // no pressure — need is handled here
    const severity = (100 - val) / 100;
    if (key === 'social' && cat === 'home' && curSatisfied !== 'fully') {
      stayProb -= severity * 0.35;
    } else {
      stayProb -= severity * 0.15;
    }
  }

  // ── COMBINED PRESSURES — only for needs NOT fully satisfied here ─────────
  const unmetUrgentKeys = urgentKeys.filter(k => perNeedQuality[k] !== 'fully');
  const unmetUrgentCount = unmetUrgentKeys.length;
  if (unmetUrgentCount >= 2) {
    stayProb -= 0.10 * (unmetUrgentCount - 1);
    if (unmetUrgentKeys.includes('social') && unmetUrgentKeys.includes('hunger') && cat === 'home')
      stayProb -= 0.15;
    if (unmetUrgentKeys.includes('social') && (char.trait_competitive || /gym|fitness|workout/.test((char.health_habits || '').toLowerCase())))
      stayProb -= 0.10;
    if (unmetUrgentKeys.includes('hunger') && (vals.financial || 60) < 40 && cat === 'home')
      stayProb += 0.10;
  }

  // ── PERSONALITY ────────────────────────────────────────────────────────
  const se = char.social_energy || 'ambivert';
  if (se === 'extrovert' || se === 'mostly_extrovert') stayProb -= 0.12;
  if (se === 'introvert' || se === 'mostly_introvert') stayProb += 0.10;
  if (char.trait_flirty || char.trait_uninhibited) stayProb -= 0.08;
  if (char.trait_stubborn) stayProb -= 0.05;
  if (char.trait_conscientious) stayProb += 0.06;

  // ── EMOTIONAL STATE ────────────────────────────────────────────────────
  const emo = (char.emotional_state || 'calm').toLowerCase();
  if (['joyful', 'excited', 'bored', 'restless'].includes(emo)) stayProb -= 0.10;
  if (['sad', 'overwhelmed', 'burnt out', 'grief'].includes(emo)) stayProb += 0.12;

  // ── TIME OF DAY ────────────────────────────────────────────────────────
  if (isEvening && urgentKeys.includes('social')) stayProb -= 0.10;
  if (isLate) stayProb += 0.15;

  // ── QUIRKS ────────────────────────────────────────────────────────────
  const quirks = char.quirks || [];
  for (const q of quirks) {
    if (!q.active) continue;
    if (q.quirk_id === 'homebody') stayProb += q.intensity === 'strong' ? 0.15 : 0.08;
    if (q.quirk_id === 'thrill_seeker') stayProb -= 0.10;
  }

  return Math.max(0.05, Math.min(0.92, stayProb));
}

// ── RAW NEED VALUES ────────────────────────────────────────────────────────────
function needValues(char) {
  const needs_locks = char.needs_locks || {};
  return {
    hunger:   needs_locks.hunger ? 100 : (char.hunger_value          ?? 70),
    energy:   needs_locks.energy ? 100 : (char.energy_value          ?? 75),
    social:   needs_locks.social ? 100 : (char.social_value          ?? 65),
    health:   needs_locks.health ? 100 : (char.health_value          ?? 80),
    mental:   needs_locks.mental ? 100 : (char.mental_value          ?? 70),
    hygiene:  needs_locks.hygiene ? 100 : (char.hygiene_value         ?? 75),
    comfort:  needs_locks.comfort ? 100 : (char.comfort_value         ?? 70),
    financial: needs_locks.financial ? 100 : (char.financial_need_value ?? 60),
  };
}


// ── NIGHTLIFE / CLUB DETECTION ────────────────────────────────────────────────
// A location is "nightlife" if its category is 'social' and its name/subtype
// suggests a club, bar, lounge, or nightlife venue. food_drink (cafés, restaurants)
// are NOT considered nightlife — only dedicated nightlife venues.
function isNightlifeVenue(location) {
  if (location.category !== 'social') return false;
  const name = (location.name || '').toLowerCase();
  const subtypes = (location.subtype || []).map(s => s.toLowerCase());
  const nightlifeKeywords = ['club', 'bar', 'lounge', 'nightclub', 'night club', 'pub', 'tavern', 'disco', 'bottle service', 'vip section'];
  return nightlifeKeywords.some(k => name.includes(k) || subtypes.includes(k));
}

// ── NIGHTLIFE ELIGIBILITY CHECK ───────────────────────────────────────────────
// Returns { allowed: bool, penalty: number, reason: string }
// Penalty is subtracted from score. Allowed=false means score forced negative.
function computeNightlifePenalty(char, nowET) {
  const nowMin = nowET.getHours() * 60 + nowET.getMinutes();
  const dowNow = nowET.getDay(); // 0=Sun

  // DAYTIME BLOCK: clubs/bars don't make sense before 5pm (17:00)
  if (nowMin < 17 * 60) {
    return { allowed: false, penalty: 999, reason: 'daytime_block' };
  }

  // WORK/SCHOOL TOMORROW BLOCK: if character has work or school before 10am tomorrow, penalize heavily
  const tomorrowDow = (dowNow + 1) % 7;
  const hasWorkTomorrow = Array.isArray(char.work_days) &&
    char.work_days.includes(tomorrowDow) &&
    char.work_start_time &&
    toMin(char.work_start_time) < 10 * 60;
  const hasSchoolTomorrow = char.student_status === 'enrolled' && char.education_location_id;
  // Also block if work is TODAY and shift hasn't started yet but is early
  const hasEarlyWorkToday = Array.isArray(char.work_days) &&
    char.work_days.includes(dowNow) &&
    char.work_start_time &&
    toMin(char.work_start_time) < 9 * 60;

  // Disciplined characters always skip nightlife before work/school
  if (char.trait_conscientious || char.trait_law_abiding || char.trait_goody_two_shoes) {
    if (hasWorkTomorrow || hasSchoolTomorrow || hasEarlyWorkToday) {
      return { allowed: false, penalty: 999, reason: 'disciplined_before_obligations' };
    }
  }

  // Non-disciplined characters: heavy penalty before early work/school
  let penalty = 0;
  if (hasWorkTomorrow || hasSchoolTomorrow || hasEarlyWorkToday) {
    penalty += 4; // significant penalty but not absolute block
  }

  // FINANCIAL PENALTY: low financial value = character is broke/anxious about money
  const financial = char.financial_need_value ?? 60;
  if (financial < 30) {
    // Bougie characters still go even when broke (denial)
    if (!char.trait_bougie && !char.trait_risk_taker) {
      return { allowed: false, penalty: 999, reason: 'financially_blocked' };
    }
    penalty += 3;
  } else if (financial < 50) {
    penalty += 2; // moderate financial concern
  }

  // ENERGY PENALTY: tired characters should rest, not party
  const energy = char.energy_value ?? 75;
  if (energy < 40) {
    penalty += 3;
  } else if (energy < 60) {
    penalty += 1;
  }

  // PERSONALITY BONUSES: some traits make nightlife more appropriate
  if (char.trait_night_owl)     penalty -= 2; // Night owls naturally stay up
  if (char.trait_risk_taker)    penalty -= 1; // Risk takers embrace nightlife
  if (char.trait_bougie)        penalty -= 1; // Bougie characters like upscale venues
  if (char.trait_uninhibited)   penalty -= 1; // Uninhibited characters enjoy parties
  if (char.trait_insatiable)    penalty -= 1; // Insatiable always wants more
  if (char.trait_philanderer)   penalty -= 1; // Philanderers frequent bars/clubs

  // PERSONALITY PENALTIES: some traits actively resist nightlife
  if (char.trait_conscientious) penalty += 2; // Rule-followers avoid late nights
  if (char.trait_morning_person) penalty += 2; // Morning people go to bed early
  if (char.trait_parental)      penalty += 2; // Parents don't party randomly
  if (char.trait_stubborn && char.resolved_source_reason === 'work_schedule') penalty += 1;

  // QUIRK MODIFIERS
  const quirks = char.quirks || [];
  for (const q of quirks) {
    if (!q.active) continue;
    if (q.quirk_id === 'drinker') penalty -= (q.intensity === 'strong' ? 2 : 1); // drinkers like bars
    if (q.quirk_id === 'homebody') penalty += (q.intensity === 'strong' ? 3 : 2);
    if (q.quirk_id === 'disciplined') penalty += (q.intensity === 'strong' ? 3 : 1);
    if (q.quirk_id === 'thrill_seeker') penalty -= 1;
    if (q.quirk_id === 'workaholic') penalty += 1;
  }

  // FREQUENCY CAP: check recent_location_history for nightlife visits
  // If character went to a nightlife venue in last 2 days, add penalty
  // If 3+ times in last 7 days, add heavy penalty (cap at realistic frequency)
  const history = char.recent_location_history || [];
  const now = nowET.getTime();
  const twoDaysMs = 2 * 24 * 60 * 60 * 1000;
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  // Count recent nightlife visits from history (uses destination_location_name heuristic)
  const nightlifeKeywords = ['club', 'bar', 'lounge', 'nightclub', 'pub', 'tavern', 'disco'];
  const recentNightlifeVisits = history.filter(h => {
    if (!h.timestamp && !h.arrived_at) return false;
    const visitTime = new Date(h.timestamp || h.arrived_at).getTime();
    if (now - visitTime > sevenDaysMs) return false;
    const locName = (h.location_name || '').toLowerCase();
    return nightlifeKeywords.some(k => locName.includes(k));
  });

  const withinTwoDays = recentNightlifeVisits.filter(h => {
    const visitTime = new Date(h.timestamp || h.arrived_at).getTime();
    return now - visitTime <= twoDaysMs;
  });

  if (withinTwoDays.length >= 1) {
    penalty += 2; // went recently — not again so soon
  }
  if (recentNightlifeVisits.length >= 3) {
    penalty += 3; // heavy nightlife pattern — pump the brakes
  }
  if (recentNightlifeVisits.length >= 5) {
    // Only night owls, risk-takers, drinkers (strong quirk), or uninhibited can override
    const hasNightlifePersonality = char.trait_night_owl || char.trait_risk_taker || char.trait_uninhibited ||
      quirks.some(q => q.active && q.quirk_id === 'drinker' && q.intensity === 'strong');
    if (!hasNightlifePersonality) {
      return { allowed: false, penalty: 999, reason: 'nightlife_frequency_cap_exceeded' };
    }
    penalty += 2;
  }

  return { allowed: true, penalty: Math.max(0, penalty), reason: null };
}

// ── LOCATION SCORER ────────────────────────────────────────────────────────────
// Score scales with urgency so correct category wins harder when need is worse.
function scoreLocation(location, char, vals, nowET) {
  let score = 0;
  const cat = location.category || 'generic';
  const se = char.social_energy || 'ambivert';

  // Every level below is that need's own significance. 50 hygiene is ordinary and carries no
  // pressure here; 50 mental is a critical concern and does. The scorer must never treat the
  // two identically because the numbers match.
  const hungerU  = urgencyLevel(vals.hunger, 'hunger');
  const energyU  = urgencyLevel(vals.energy, 'energy');
  const socialU  = urgencyLevel(vals.social, 'social');
  const healthU  = urgencyLevel(vals.health, 'health');
  const mentalU  = urgencyLevel(vals.mental, 'mental');
  const hygieneU = urgencyLevel(vals.hygiene, 'hygiene');
  const comfortU = urgencyLevel(vals.comfort, 'comfort');

  // ── ESTABLISHED SHOPPING INTEREST (existing traits + quirks) ────────────
  // A preference inside a destination the scorer is already choosing. It is only
  // applied inside the existing optional-activity branches below, so it can never
  // create a destination, a trip, or a movement trigger on its own.
  // Venue type is stored in subtype (SUBTYPE_OPTIONS); venue_types is the secondary field.
  const _vt = [...(location.subtype || []), ...(location.venue_types || [])].map(v => String(v).toLowerCase());
  const _qw = (id) => {
    const q = (char.quirks || []).find(x => x && x.quirk_id === id && x.active !== false);
    return !q ? 0 : q.intensity === 'strong' ? 1.5 : q.intensity === 'mild' ? 0.6 : 1;
  };
  const isRetailVenue = cat === 'business' &&
    ['clothing_store', 'shoe_store', 'sneaker_store', 'accessories_store', 'bookstore', 'record_store', 'electronics_store', 'home_goods_store', 'thrift_store', 'retail_store', 'mall', 'shopping_district'].some(v => _vt.includes(v));
  const _shoeShop = isRetailVenue && (_vt.includes('sneaker_store') || _vt.includes('shoe_store'));
  const _premiumShop = isRetailVenue && /boutique|luxury|designer|premium|atelier|haute|jewel/i.test(location.name || '');
  const _bal = char._financialBalance;
  const _canBuy = _bal === undefined || _bal === null || _bal >= 40;
  const retailAppeal = (isRetailVenue && _canBuy)
    ? 0.9 * _qw('shopaholic')
      + 1.3 * _qw('sneaker_obsession') * (_shoeShop ? 1 : 0.15)
      + 0.9 * _qw('luxury_oriented') * (_premiumShop ? 1 : 0.3)
      + 0.4 * (_qw('generous_spender') + (char.trait_generous ? 1 : 0))
      + (char.trait_bougie ? (_premiumShop ? 0.7 : 0.2) : 0)
      - 1.2 * (_qw('frugal') + _qw('financially_anxious'))
    : 0;

  // A place is scored by what it actually CONTAINS. Inside a World, a resort or a mixed-use
  // property the restaurant, the bar, the gym, the clinic and the public spaces are the real
  // destinations, and they share the property's own id. Scoring the property by its best
  // internal establishment is what lets a resident or a guest consider it at all: by its own
  // generic category the property held nothing to eat, nothing to do and nobody to see.
  // The space itself is named by bestInternalSpace when the move is committed.
  const _internal = bestInternalSpace(location, char, vals, nowET, scoreLocation);
  if (_internal) score += _internal.score;

  // ── HUNGER — drives eating, NOT grocery shopping ────────────────────────
  const isIntro = ['introvert', 'mostly_introvert'].includes(se);
  if (hungerU >= 2) {
    if (cat === 'food_drink') {
      const hasSocialUrgent = socialU >= 2;
      if (isIntro && !hasSocialUrgent) {
        score += 2 + hungerU; // reduced — cooking at home is preferred
      } else {
        score += 3 + hungerU * 2;
      }
    }
    // Grocery is NO LONGER hunger-driven — inventory-driven below
    if (cat === 'home')       score += isIntro ? (3 + hungerU * 1.5) : (1 + Math.floor(hungerU * 0.5));
  }

  // ── INVENTORY-DRIVEN GROCERY — uses preloaded HouseholdResource data ────
  if (cat === 'grocery') {
    const inventoryData = char._householdInventory;
    if (inventoryData) {
      const level = inventoryData.inventoryLevel;
      const foodVal = inventoryData.homeFoodValue || 0;
      if (level === 'empty') {
        score += 4 + hungerU; // urgent — no food at home, must shop
      } else if (level === 'critical') {
        score += 3 + hungerU;
      } else if (level === 'low') {
        score += 2;
      } else {
        // healthy or full — grocery is not needed
        score -= 5;
      }
    } else {
      // No inventory data — default: neutral (don't assume either way)
      score += 0;
    }
  }

  // ── AFFORDABILITY-AWARE SCORING ─────────────────────────────────────────
  // Penalize spending destinations when character has low funds AND food at home
  {
    const balance = char._financialBalance;
    const inventoryData = char._householdInventory;
    const hasHomeFood = inventoryData && inventoryData.homeFoodValue > 0;
    const isSpendingCat = cat === 'food_drink' || cat === 'grocery' || isRetailVenue ||
      (cat === 'social' && (location.name || '').toLowerCase().includes('bar'));

    if (isSpendingCat && balance !== undefined && balance !== null) {
      // Expected cost estimate
      let expectedCost = 50; // default
      if (cat === 'food_drink') expectedCost = 35;
      if (cat === 'grocery') expectedCost = 80;
      const isNightlife = (location.name || '').toLowerCase().includes('club') ||
        (location.name || '').toLowerCase().includes('nightclub');

      // If balance can't cover expected cost → heavily penalize
      if (balance < expectedCost * 0.5) {
        score -= 8;
        // If home food exists, strongly redirect home
        if (hasHomeFood) {
          score -= 4;
        }
      } else if (balance < expectedCost) {
        score -= 4;
        if (hasHomeFood) {
          score -= 3;
        }
      }

      // Low funds + home food → home heavily preferred for hunger
      if (hasHomeFood && balance < 50 && hungerU >= 2) {
        if (cat !== 'home') score -= 3;
      }
    }
  }

  // ENERGY → rest at home
  if (energyU >= 2) {
    if (cat === 'home') score += 3 + energyU * 2;
    if (cat === 'gym')  score -= energyU;
  }

  // SOCIAL → varies by personality
  if (socialU >= 2) {
    const intro = ['introvert', 'mostly_introvert'].includes(se);
    if (intro) {
      if (cat === 'outdoor') score += 2 + socialU;
      if (cat === 'home')    score -= socialU;
    } else {
      if (cat === 'social' || cat === 'food_drink') score += 3 + socialU * 2;
      if (cat === 'outdoor' || cat === 'gym')       score += 2 + socialU;
      if (cat === 'home')                           score -= 2 + socialU;
    }
  }

  // HEALTH → medical care — scales most aggressively
  if (healthU >= 2) {
    if (cat === 'medical')  score += 4 + healthU * 3;
    if (cat === 'home')     score += 1 + healthU;
    if (cat === 'gym')      score -= healthU * 2;
    if (cat === 'social')   score -= healthU;
  }

  // MENTAL / STRESS → calm environments
  if (mentalU >= 2) {
    if (['outdoor', 'home', 'religion'].includes(cat)) score += 2 + mentalU;
    if (cat === 'gym') score += 1 + mentalU;
    // Retail Therapy: shopping as coping when mood is low — quirk holders only.
    if (isRetailVenue && _canBuy) score += (1 + mentalU * 0.5) * _qw('retail_therapy');
  }

  // ── REPAIRED: HYGIENE — home/self-care only, PENALIZE food/social/outdoor ──
  if (hygieneU >= 2) {
    if (cat === 'home') score += 3 + hygieneU * 2;
    if (cat === 'gym') {
      const features = (location.features || []).map(f => f.toLowerCase());
      if (features.some(f => f.includes('shower') || f.includes('locker')))
        score += 2 + hygieneU;
      else
        score -= 1;
    }
    // PENALIZE food/social/outdoor — these are NOT for hygiene
    if (cat === 'food_drink') score -= 4;
    if (cat === 'social') score -= 4;
    if (cat === 'outdoor') score -= 3;
    if (cat === 'grocery') score -= 3;
  }

  // COMFORT → change of scenery
  if (comfortU >= 2) {
    if (cat === 'outdoor' || cat === 'food_drink') score += 1 + comfortU;
    if (cat === 'home') score -= 1;
    // Retail outings appeal where the character's established interest is shopping.
    if (retailAppeal > 0) score += retailAppeal + comfortU * 0.5;
  }

  // BASE social energy preference (minor, overridden by urgent needs)
  if (se === 'extrovert' && ['social', 'food_drink', 'outdoor'].includes(cat))      score += 1;
  if (['introvert', 'mostly_introvert'].includes(se) && ['home', 'outdoor'].includes(cat)) score += 1;

  // ── REPAIRED: COMBINED PRESSURE BONUSES — boosted multipliers ───────────
  {
    const urgentCount = [hungerU, energyU, socialU, healthU, mentalU, hygieneU, comfortU]
      .filter(u => u >= 2).length;

    if (urgentCount >= 2) {
      // hunger + social → dining out
      if (hungerU >= 2 && socialU >= 2 && cat === 'food_drink') score += 5;
      // hunger + social → picnic/outdoor
      if (hungerU >= 2 && socialU >= 2 && cat === 'outdoor')   score += 2;
      // social + fitness → gym
      if (socialU >= 2 && /gym|fitness|workout/.test((char.health_habits || '').toLowerCase()) && cat === 'gym') score += 4;
      // social + mental → calm social
      if (socialU >= 2 && mentalU >= 2 && (cat === 'outdoor' || cat === 'religion' || cat === 'community')) score += 3;
      // hunger + broke → grocery
      if (hungerU >= 2 && (vals.financial || 60) < 40 && cat === 'grocery') score += 3;
      // energy + comfort → home double benefit
      if (energyU >= 2 && comfortU >= 2 && cat === 'home') score += 3;
    }
  }

  // ── SOCIAL WORKPLACE RECOGNITION ──────────────────────────────────────────
  // A people-facing shift (bar, restaurant, salon, school, retail, medical, …) has
  // already met social need, so it must not route them to another social venue.
  // Detection uses resolved_source_reason + the work location's category/subtype.
  // Modifies NEED SCORING ONLY — the character's actual social_value is unchanged.
  {
    const presenceSource = char.resolved_source_reason || '';
    const currentlyAtWork = char.resolved_presence_status === 'at_work';
    const justFinishedWork = presenceSource === 'work_schedule' ||
      presenceSource === 'autonomous_need' ||
      (char.resolved_location_type === 'work' && !currentlyAtWork);

    if (currentlyAtWork || justFinishedWork) {
      // Resolve the work location to determine if it is people-facing
      const workLocId = char.occupation_location_id || char.current_work_location_id;
      const workLoc = userLocations.find(l => l.id === workLocId);

      if (workLoc) {
        const wCat = (workLoc.category || '').toLowerCase();
        const wName = (workLoc.name || '').toLowerCase();
        const wSubtypes = (workLoc.subtype || []).map(s => s.toLowerCase());

        // People-facing workplace detection
        const isPeopleFacingWorkplace = (
          wCat === 'food_drink' ||
          wCat === 'social' ||
          (wCat === 'education' && workLoc.school_type) ||
          wCat === 'medical' ||
          wCat === 'community' ||
          wSubtypes.includes('salon') ||
          wSubtypes.includes('retail') ||
          wSubtypes.includes('customer_service') ||
          wName.includes('bar') || wName.includes('restaurant') || wName.includes('cafe') ||
          wName.includes('salon') || wName.includes('shop') || wName.includes('store') ||
          wName.includes('clinic') || wName.includes('hospital') || wName.includes('school') ||
          wName.includes('centre') || wName.includes('center') || wName.includes('service')
        );

        if (isPeopleFacingWorkplace) {
          // Reduce social urgency for location scoring — the character already
          // had social contact during their work shift. They should NOT be routed
          // to another social venue immediately after work.
          // This is a scoring modifier only — actual social_value is unchanged.
          if (socialU >= 1) {
            // Downgrade social urgency by one level for scoring purposes
            // Urgent social (>=2) → awareness (1), awareness (1) → none (0)
            const adjustedSocialU = Math.max(0, socialU - 1);
            // Recompute social contribution with adjusted urgency
            const isIntro = ['introvert', 'mostly_introvert'].includes(se);
            if (adjustedSocialU >= 2) {
              if (isIntro) {
                if (cat === 'outdoor' || cat === 'home') score += 2 + adjustedSocialU;
              } else {
                if (cat === 'social' || cat === 'food_drink') score += 1 + adjustedSocialU; // reduced weight
                if (cat === 'outdoor' || cat === 'gym') score += 2 + adjustedSocialU;
              }
            }
            // Log the modifier for observability — no hidden state written to Character
            console.log(`[autonomousMovement] ${char.name}: social workplace modifier active — social urgency downgraded for location scoring only`);
          }

          // ── POST-SOCIAL-SHIFT SATURATION PENALTY ──────────────────────────
          // If the character just finished a people-facing work shift, they are
          // socially saturated. They do NOT need another crowded venue.
          // Home gets a decompression bonus. Social/nightlife venues are heavily
          // penalized. food_drink is reduced but eating-for-hunger remains valid.
          if (justFinishedWork) {
            if (cat === 'social' || isNightlifeVenue(location)) {
              score -= 5; // "I just spent hours in a crowded venue — I need to decompress, not find another one"
            }
            if (cat === 'home') {
              score += 3; // decompression after a social shift — "I need my own space"
            }
            // food_drink: reduce social draw (the "let's go out" impulse)
            // Hunger scoring from the hungerU section above is untouched.
            if (cat === 'food_drink') {
              score -= 2;
            }
          }
        }
      }
    }
  }

  // ── NIGHTLIFE PENALTY: applied AFTER base scoring ───────────────────────
  // Only applies to confirmed nightlife venues (clubs, bars, lounges).
  // cafés, restaurants (food_drink), parks, gyms are unaffected.
  if (nowET && isNightlifeVenue(location)) {
    const { allowed, penalty } = computeNightlifePenalty(char, nowET);
    if (!allowed) {
      return -999; // Force this location out of selection pool
    }
    score -= penalty;
  }

  // ── DECISION WEIGHT MODULATION ────────────────────────────────────────────
  // Decision weights from the character's live context modulate raw urgency scores.
  // This is the bridge between the decision engine and movement routing.
  // Characters on shift tolerate more hunger before food-seeking. Tired characters
  // avoid gyms. Conscientious characters favor obligations over recreation.
  {
    const dw = (char._decisionWeights) || null;
    if (dw) {
      // Schedule gravity: work/school on shift suppresses non-essential movement
      if (dw.work > 0.30 || dw.education > 0.25) {
        if (cat === 'social' || cat === 'outdoor') score *= 0.4;
        if (isNightlifeVenue(location)) score *= 0.3;
        if (cat === 'gym') score *= 0.5;
      }
      // Rest weight: tired characters go home, avoid energy-draining locations
      if (dw.rest > 0.30) {
        if (cat === 'home' || cat === 'generic') score *= 1.3;
        if (cat === 'gym') score *= 0.5;
        if (isNightlifeVenue(location)) score *= 0.4;
        if (cat === 'social') score *= 0.6;
      }
      // Eat weight: hungry characters prioritize food
      if (dw.eat > 0.20) {
        if (cat === 'food_drink' || cat === 'grocery') score *= 1.3;
        if (cat === 'home') score *= 1.1; // can cook at home
      }
      // Social weight: social need drives venue selection
      if (dw.social > 0.15) {
        if (cat === 'social' || cat === 'food_drink' || cat === 'outdoor') score *= 1.2;
        if (cat === 'home') score *= 0.9; // staying home doesn't help social need
      }
      // Recreation weight: free-time characters explore
      if (dw.recreation > 0.05) {
        if (cat === 'social' || cat === 'outdoor' || cat === 'gym') score *= 1.15;
        if (cat === 'home') score *= 0.9;
      }
      // Confinement: restricted characters can only go home/rest
      if (dw.emergency) {
        if (cat !== 'home' && cat !== 'generic' && cat !== 'medical') score = Math.min(score, -1);
      }
    }
  }

  // ── PRE-SLEEP UNWIND CONTEXT ─────────────────────────────────────────────
  // If the character is within ~60 minutes of their natural sleep window,
  // gently nudge them toward quieter choices. This is CONTEXT, not authority.
  // It does NOT force sleep. It does NOT block movement. It does NOT evict visits.
  // It simply makes home score a bit higher and demanding new activities score lower.
  // Characters who are night owls, have obligations, or have overridden their schedule
  // are unaffected — the energy system handles their actual sleep onset.
  if (nowET && char.sleep_start_time) {
    const toMinLocal = (t) => { if (!t) return null; const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); };
    const sleepStartMin = toMinLocal(char.sleep_start_time);
    if (sleepStartMin !== null) {
      const nowMin = nowET.getHours() * 60 + nowET.getMinutes();
      const preWindMin = (sleepStartMin - 60 + 1440) % 1440;
      const inUnwindWindow = preWindMin > sleepStartMin
        ? (nowMin >= preWindMin || nowMin < sleepStartMin)
        : (nowMin >= preWindMin && nowMin < sleepStartMin);
      // Only apply if not night owl, not already overriding schedule, not critically needing something else
      const isNightOwl = char.trait_night_owl === true;
      const hasAwakeOverride = char.decided_to_stay_up_until &&
        new Date(char.decided_to_stay_up_until) > nowET;
      if (inUnwindWindow && !isNightOwl && !hasAwakeOverride) {
        // Nudge home up, nudge demanding activities down — gentle, proportional
        if (cat === 'home' || cat === 'generic') score += 2;
        if (cat === 'gym') score -= 1;
        if (isNightlifeVenue(location)) score -= 2;
      }
    }
  }

  return score;
}

// ── BEST LOCATION SELECTOR ─────────────────────────────────────────────────────
function selectBestLocation(locations, char, vals, nowET) {
  if (!locations || locations.length === 0) return null;

  const scored = locations
    .map(loc => ({ location: loc, score: scoreLocation(loc, char, vals, nowET) }))
    .sort((a, b) => b.score - a.score);

  // Must score positive — no movement just to move
  const positives = scored.filter(s => s.score > 0);
  if (positives.length === 0) return null;

  // Weighted random from top 3 to avoid robotic repetition
  const top = positives.slice(0, Math.min(3, positives.length));
  const weights = top.length === 1 ? [1] : top.length === 2 ? [0.65, 0.35] : [0.50, 0.30, 0.20];
  const roll = Math.random();
  let cum = 0;
  for (let i = 0; i < top.length; i++) {
    cum += weights[i] || 0;
    if (roll <= cum) return top[i].location;
  }
  return top[0].location;
}

// ═══════════════════════════════════════════════════════════════════════════════
// DIRECT LOCATION WRITE — active_created_character autonomous travel does NOT use
// TravelSession records, transit phases, ETAs, or cross-function arrival completion.
// Characters move immediately: write destination, begin need fulfillment/dwell.
// ═══════════════════════════════════════════════════════════════════════════════

// The single authoritative writer now lives in ./destinationCommit.ts. Its contract is
// unchanged — one confirmed result every caller must read before acting on an arrival.

// ── REMOVED: TravelSession transit model functions ──
// deterministicFloat, jitterMinutes, estimateTravelTime, and createAutonomousTravelSession
// were all part of the TravelSession transit model that does not belong in
// active_created_character autonomous travel. Characters move immediately — no transit phase.
// Use writeCharacterToDestination() for direct location writes.


// ── MAIN HANDLER ───────────────────────────────────────────────────────────────
Deno.serve(async (req) => {
  const base44 = createClientFromRequest(req);
  try {
    // The contextual naming allowances belong to ONE run. A warm isolate serving several
    // runs must not carry a spent allowance forward: a later run's needs fulfilment would be
    // refused because an earlier run had already named its destinations.
    resetContextualNamingBudget();
    _timeAuthorities = null;
    _arrivalCommitmentsForRun = null;


    // The user's presence never suspends autonomous behavior. Whether the user is on Home,
    // in Chat, in Travel, on a profile or inside a Scene, characters keep recognizing and
    // addressing their own Life Needs through this same run. Presence is not a movement lock.

    // ── LOAD active_created_character — FILTERED, not full list ──────────────
    // Cap at 100 (was 500 via unfiltered .list()). Sorted by most-recently-updated
    // so the most active characters are processed first within the MAX_MOVES_PER_RUN cap.
    // Using a filter instead of .list() avoids loading ALL character types unnecessarily.
    // ── OPTIONAL SCOPE — one authorized subject ──────────────────────────────
    // A verification run names exactly the characters it is allowed to process. The
    // scheduled production cycle sends no scope and keeps processing the whole eligible
    // population exactly as before. A scoped run exercises THIS SAME production logic for
    // the named characters only, so a test can never move a character who was not
    // authorized for testing.
    let scopedIds = null;
    try {
      const body = await req.clone().json();
      if (Array.isArray(body?.character_ids) && body.character_ids.length) {
        scopedIds = body.character_ids.filter((id) => typeof id === 'string');
      }
    } catch { /* no body — an ordinary production run */ }

    const _charQuery = scopedIds
      ? { character_type: 'active_created_character', status: 'active', id: { $in: scopedIds } }
      : { character_type: 'active_created_character', status: 'active' };
    let characters = [];
    try {
      characters = await base44.entities.Character.filter(_charQuery, '-updated_date', scopedIds ? scopedIds.length : 100);
    } catch {
      try {
        characters = await base44.asServiceRole.entities.Character.filter(_charQuery, '-updated_date', scopedIds ? scopedIds.length : 100);
      } catch (e2) {
        return Response.json({ error: `Character load failed: ${e2.message}` }, { status: 500 });
      }
    }

    // A home is the ordinary place to move from; a legitimate stay is another (see
    // eligibility.ts). This decides only who is CONSIDERED, never where they may go.
    const eligible = characters.filter(isMovementEligible);

    console.log(`[autonomousMovement] Eligible: ${eligible.length}`);

    // ── GROUP BY owner_email (strict isolation) ──────────────────────────────
    const byUser = {};
    for (const c of eligible) {
      if (!byUser[c.owner_email]) byUser[c.owner_email] = [];
      byUser[c.owner_email].push(c);
    }

    // RATE LIMIT GOVERNOR: cap total writes per run to 8 across all users.
    // This prevents burst storms when many characters all need movement simultaneously.
    // The 30-minute interval ensures all characters cycle through within 2-3 runs.
    const MAX_MOVES_PER_RUN = 8;
    let totalMoved = 0;
    const moveLog = [];
    const blockedLog = [];
    const skippedLog = [];

    for (const [userEmail, userChars] of Object.entries(byUser)) {
      // Load ONLY this user's locations (owner_email scope)
      let userLocations = [];
      try {
        userLocations = await base44.entities.LocationReference.filter({ owner_email: userEmail });
      } catch (locErr) {
        const is429 = locErr?.message?.includes('429') || locErr?.message?.includes('Rate limit');
        if (is429) {
          console.warn(`[autonomousMovement] 429 on location load for ${userEmail} — stopping run to avoid storm`);
          break; // Stop entire automation run — do not process further users
        }
        try {
          userLocations = await base44.asServiceRole.entities.LocationReference.filter({ owner_email: userEmail });
        } catch (e2) {
          console.warn(`[autonomousMovement] Location load failed for ${userEmail}:`, e2.message);
          continue;
        }
      }

      // Check if autonomous travel is enabled for this user (default: ON)
      // owner_email is the sole ownership source of truth — created_by is permanently forbidden
      let autonomousTravelEnabled = true;
      try {
        const userSettingsList = await base44.asServiceRole.entities.UserSettings.filter({ owner_email: userEmail }, null, 1);
        const userSettings = userSettingsList?.[0];
        if (userSettings && userSettings.autonomous_travel_enabled === false) {
          autonomousTravelEnabled = false;
        }
      } catch { /* non-fatal — default to enabled */ }

      // ── RECONNECTED: needs-driven sleep evaluation (existing owner) ─────────
      // simulateActiveCharacterNeeds owns needs/sleep evaluation and the
      // authoritative sleeping commitment (via enforceCharacterLocationPresence).
      // Its prior dedicated triggers are archived, so this existing active
      // scheduled run re-invokes the existing needs owner per user. This caller
      // only initiates the existing process; it does not absorb thresholds,
      // eligibility, or sleep ownership. Fresh state is re-fetched so the
      // movement loop below cannot overwrite a freshly committed 'sleeping'
      // presence with a stale 'home' move.
      try {
        // A scoped run stays scoped through the needs pass too, or one fixture's test could
        // still change unauthorized characters' needs, sleep and presence.
        await base44.asServiceRole.functions.invoke('simulateActiveCharacterNeeds', {
          ownerEmail: userEmail,
          ...(scopedIds ? { characterIds: scopedIds } : {}),
        });
        const _refreshed = await base44.asServiceRole.entities.Character.filter(
          { character_type: 'active_created_character', status: 'active', owner_email: userEmail },
          '-updated_date', 100
        ).catch(() => null);
        if (_refreshed && _refreshed.length > 0) {
          // A scoped verification run stays scoped: the refresh after the needs pass must
          // not widen the run back to the whole account.
          byUser[userEmail] = _refreshed.filter((c) =>
            isMovementEligible(c) && (!scopedIds || scopedIds.includes(c.id)));
        }
      } catch (_needsErr) {
        console.warn(`[autonomousMovement] simulateActiveCharacterNeeds invoke failed for ${userEmail}: ${_needsErr?.message || 'unknown'}`);
      }

      for (const char of (byUser[userEmail] || userChars)) {
        const status = char.resolved_presence_status || '';
        const reason = char.resolved_source_reason || '';
        const nowET = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
        const vals = needValues(char);
        const energyUrgency = urgencyLevel(vals.energy, 'energy');

        // ── DECISION WEIGHTING FOR MOVEMENT ROUTING ─────────────────────────
        // Compute inline decision weights so the location scorer can modulate
        // scores based on the character's full context (schedule, needs, traits, time).
        // Attached to char._decisionWeights for use in scoreLocation.
        {
          const nowET2 = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
          const cur = nowET2.getHours() * 60 + nowET2.getMinutes();
          const dow = nowET2.getDay();
          const hour = nowET2.getHours();

          // Check if currently on shift
          let onShiftNow = false;
          if (char.work_start_time && char.work_end_time && Array.isArray(char.work_days) && char.work_days.includes(dow)) {
            const [sh, sm = 0] = char.work_start_time.split(':').map(Number);
            const [eh, em = 0] = char.work_end_time.split(':').map(Number);
            if (cur >= sh * 60 + sm && cur < eh * 60 + em) onShiftNow = true;
          }
          if (!onShiftNow && Array.isArray(char.additional_occupation_locations)) {
            for (const entry of char.additional_occupation_locations) {
              if (entry.location_id) {
                // Linked location — worker_shifts[characterId] is the authoritative schedule.
                // shift_start/shift_end on the entry are synchronized copies, not a fallback authority.
                const loc = userLocations.find(l => l.id === entry.location_id);
                const shift = loc ? loc.worker_shifts?.[char.id] : null;
                if (shift?.start && shift?.end) {
                  // No recorded working day means no shift today — never every day.
                  const shiftDays = Array.isArray(shift.days) ? shift.days : [];
                  if (!shiftDays.includes(dow)) continue;
                  const [sh, sm = 0] = shift.start.split(':').map(Number);
                  const [eh, em = 0] = shift.end.split(':').map(Number);
                  if (cur >= sh * 60 + sm && cur < eh * 60 + em) { onShiftNow = true; break; }
                }
              } else if (entry.is_rabbit_hole === true) {
                // Rabbit hole — entry.shift_start/shift_end are the only source
                if (entry.shift_start && entry.shift_end) {
                  // No recorded working day means no shift today — never every day.
                  const shiftDays = Array.isArray(entry.work_days) ? entry.work_days : [];
                  if (!shiftDays.includes(dow)) continue;
                  const [sh, sm = 0] = entry.shift_start.split(':').map(Number);
                  const [eh, em = 0] = entry.shift_end.split(':').map(Number);
                  if (cur >= sh * 60 + sm && cur < eh * 60 + em) { onShiftNow = true; break; }
                }
              }
            }
          }

          const isStudent = char.student_status === 'enrolled';
          const isSchoolDay = isStudent && ![0, 6].includes(dow);
          const isLate = hour >= 22 || hour < 5;

          // ── PRESSURE CURVES: same as simulateActiveCharacterNeeds ──────
          const pCurve = (value, curve) => {
            for (let i = 0; i < curve.length - 1; i++) {
              const [vHi, pHi] = curve[i], [vLo, pLo] = curve[i+1];
              if (value >= vLo && value <= vHi) {
                const range = vHi - vLo;
                if (range === 0) return pHi;
                return pHi + ((vHi - value) / range) * (pLo - pHi);
              }
            }
            return value >= curve[0][0] ? curve[0][1] : curve[curve.length-1][1];
          };
          const HC = [[100,0],[70,0],[55,0.10],[45,0.18],[40,0.22],[35,0.30],[25,0.50],[20,0.65],[15,0.80],[10,0.90],[5,0.95],[0,1.0]];
          const EC = [[100,0],[80,0.03],[60,0.10],[50,0.18],[40,0.28],[35,0.35],[30,0.45],[25,0.58],[20,0.72],[15,0.82],[10,0.90],[5,0.97],[0,1.0]];
          const YC = [[100,0],[75,0],[55,0.08],[45,0.15],[40,0.20],[35,0.30],[30,0.45],[25,0.60],[20,0.75],[15,0.85],[10,0.93],[0,1.0]];
          const p = {
            hunger:  pCurve(vals.hunger ?? 70, HC),
            energy:  pCurve(vals.energy ?? 75, EC),
            hygiene: pCurve(vals.hygiene ?? 75, YC),
          };

          const dw = {
            work: 0.15, education: 0.10, rest: 0.10, eat: 0.08,
            hygiene: 0.05, social: 0.08, home: 0.05, recreation: 0.05,
          };

          const needsEnergy = vals.energy;
          const needsHealth = vals.health;
          const needsHunger = vals.hunger;
          if (needsEnergy <= 10 || needsHealth <= 15 || needsHunger <= 5) {
            dw.rest = 0.70; dw.work = 0; dw.education = 0; dw.eat = 0; dw.social = 0; dw.recreation = 0; dw.emergency = true;
          } else {
            if (onShiftNow) { dw.work = 0.40; dw.recreation = 0.01; }
            if (isSchoolDay) { dw.education = 0.30; dw.recreation = 0.03; }
            // Continuous pressure scaling (not binary thresholds)
            dw.eat     *= (1 + p.hunger  * 3.5);
            dw.rest    *= (1 + p.energy  * 3.5);
            dw.hygiene *= (1 + p.hygiene * 4.0);
            dw.home    *= (1 + p.energy  * 1.5);
            if (isLate) { dw.rest += 0.12; dw.work = Math.min(dw.work, 0.05); dw.social *= 0.5; }
            if (char.trait_conscientious) { dw.work += 0.10; dw.rest -= 0.03; }
            if (char.trait_night_owl) { dw.rest += 0.05; }
            if (char.trait_morning_person) { dw.rest -= 0.03; }
            if (char.trait_loyal) { dw.social += 0.05; }
            if (char.trait_stubborn) { dw.eat -= 0.02; }
            if (char.is_jailed || char.house_arrest_active) { dw.work = 0; dw.education = 0; dw.recreation = 0.01; dw.social *= 0.3; }
            for (const k of Object.keys(dw)) { if (k !== 'emergency') dw[k] = Math.max(0, Math.min(0.75, dw[k])); }
          }

          char._decisionWeights = dw;
        }

        // ── TIER -1: ACTIVE TRANSIT GUARD ────────────────────────────────────
        // If this character already has an active in_transit TravelSession,
        // do NOT override their location via any autonomous path.
        // Let processTravelArrivals handle the commit.
        // Exception: sleep enforcement and pass-out may cancel a session (handled below in Tier 1/2/3).
        let activeSession = null;
        try {
          const activeSessions = await base44.asServiceRole.entities.TravelSession.filter({
            owner_email: char.owner_email,
            character_id: char.id,
            route_status: 'in_transit',
          }, null, 1).catch(() => []);
          activeSession = activeSessions?.[0] || null;
        } catch { /* non-fatal */ }

        // ── ORPHANED TRAVELING PRESENCE GUARD (before session commitment check) ────
        // If the character's resolved_presence_status is 'traveling' but no active TravelSession
        // backs it, that is an orphaned state written by a previously-cancelled createTravelSession.
        // Clear it now to the canonical home/work/sleep presence so subsequent tiers work correctly.
        // This is the upstream fix for the root cause: createTravelSession writes 'traveling' to
        // resolved_presence_status, and cancellation paths never reset it.
        if (char.resolved_presence_status === 'traveling' && !activeSession) {
          const homeId = char.current_home_location_id || char.home_location_id || null;
          const isShift = (
            char.work_start_time && char.work_end_time && char.occupation_location_id &&
            char.vacation_mode !== true
          ) ? (() => {
            const nowMin2 = nowET.getHours() * 60 + nowET.getMinutes();
            const s = toMin(char.work_start_time), e = toMin(char.work_end_time);
            const _wd2 = Array.isArray(char.work_days) ? char.work_days : [];
            if (s === null || e === null || (_wd2.length > 0 && !_wd2.includes(nowET.getDay()))) return false;
            return e < s ? (nowMin2 >= s || nowMin2 < e) : (nowMin2 >= s && nowMin2 < e);
          })() : false;
          const todayET2 = nowET.toISOString().slice(0, 10);
          const hasCallout2 = char.work_exception_status === 'called_out' && char.work_exception_date === todayET2;
          // Canonical status: at_work if shift is active, otherwise home.
          // Do NOT use sleep_start_time/wake_up_time to derive sleeping — sleep status comes from energy only.
          const canonicalStatus = (isShift && !hasCallout2 && char.occupation_location_id)
            ? 'at_work'
            : 'home';
          const canonicalLocId = (isShift && !hasCallout2 && char.occupation_location_id)
            ? char.occupation_location_id
            : homeId;
          console.warn(`[autonomousMovement] ${char.name}: ORPHANED 'traveling' with no active session — clearing to '${canonicalStatus}' (canonical repair via authority)`);
          // ── ONE TRUTH: Route the canonical repair through the authority ──
          try {
            await base44.asServiceRole.functions.invoke('enforceCharacterLocationPresence', {
              character_id: char.id, owner_email: char.owner_email,
              requested_presence_status: canonicalStatus,
              requested_location_id: canonicalLocId,
              requested_source_reason: 'orphaned_travel_state_cleared',
              requested_authority: 'autonomousCharacterMovement',
              requested_timestamp: nowET.toISOString(),
            });
          } catch { /* non-fatal — authority unavailable */ }
          // Clear noncanonical travel fields (this caller owns these)
          try {
            await base44.asServiceRole.entities.Character.update(char.id, {
              travel_status:                  'not_traveling',
              travel_destination_location_id: null,
              traveling_to_location_id:       null,
              traveling_to_location_name:     null,
            });
          } catch { /* non-fatal */ }
          // Update in-memory char so subsequent tiers in this iteration see the cleared state
          char.resolved_presence_status = canonicalStatus;
          char.resolved_source_reason   = 'orphaned_travel_state_cleared';
          char.travel_status            = 'not_traveling';
          moveLog.push(`${char.name}: orphaned 'traveling' cleared → '${canonicalStatus}'`);
        }

        if (activeSession) {
          // COMMITMENT PROTECTION: sessions with interruption_allowed=false are commitment-driven
          // (character said "I'm on my way", accepted a plan, made a verbal promise).
          // These represent autonomous decisions by the character — they outrank passive needs/wants.
          // Only CONFINEMENT (jail/house_arrest) can cancel a commitment session.
          // Sleep, energy, hunger, boredom, and all other needs CANNOT cancel a commitment.
          const isCommitmentSession = activeSession.interruption_allowed === false ||
            activeSession.travel_source === 'promise';

          if (isCommitmentSession) {
            // ONLY hard confinement can interrupt a commitment session
            const confinementBlock = (
              char.is_jailed === true ||
              char.house_arrest_active === true ||
              char.resolved_presence_status === 'incarcerated' ||
              char.resolved_presence_status === 'confined' ||
              char.resolved_presence_status === 'house_arrest'
            );
            if (!confinementBlock) {
              console.log(`[autonomousMovement] ${char.name}: COMMITMENT SESSION PROTECTED (session ${activeSession.id} → ${activeSession.destination_location_name}) — autonomous needs cannot override`);
              continue;
            }
            // Confinement cancels even commitment sessions
            console.log(`[autonomousMovement] ${char.name}: CONFINEMENT overrides commitment session ${activeSession.id}`);
            await base44.asServiceRole.entities.TravelSession.update(activeSession.id, {
              route_status: 'cancelled',
              blocker_reason: 'overridden_by_confinement',
            }).catch(() => {});
            // Clear Character travel fields — session cancelled, travel metadata must not remain.
            // For active_created_character: resolved_presence_status was never set to 'traveling',
            // so only the travel action fields need clearing.
            base44.asServiceRole.entities.Character.update(char.id, {
              travel_status:                  'not_traveling',
              travel_destination_location_id: null,
              traveling_to_location_id:       null,
              traveling_to_location_name:     null,
            }).catch(() => {});
            activeSession = null;
          } else {
            // Non-commitment session: only proceed if an overriding hard condition is present.
            const overridingHardCondition = (
              char.is_jailed === true ||
              char.house_arrest_active === true ||
              char.resolved_presence_status === 'incarcerated' ||
              char.resolved_presence_status === 'confined' ||
              char.resolved_presence_status === 'house_arrest' ||
              urgencyLevel(needValues(char).energy, 'energy') >= 4   // pass-out only — no clock-based sleep window
            );
            if (!overridingHardCondition) {
              console.log(`[autonomousMovement] ${char.name}: IN_TRANSIT (session ${activeSession.id} → ${activeSession.destination_location_name}) — skip autonomous move`);
              continue;
            }
            // Hard condition overrides non-commitment transit — cancel the session before re-routing
            console.log(`[autonomousMovement] ${char.name}: HARD CONDITION overrides active transit — cancelling session ${activeSession.id}`);
            await base44.asServiceRole.entities.TravelSession.update(activeSession.id, {
              route_status: 'cancelled',
              blocker_reason: 'overridden_by_hard_condition',
            }).catch(() => {});
            // Clear Character travel fields — session cancelled, travel metadata must not remain.
            base44.asServiceRole.entities.Character.update(char.id, {
              travel_status:                  'not_traveling',
              travel_destination_location_id: null,
              traveling_to_location_id:       null,
              traveling_to_location_name:     null,
            }).catch(() => {});
            activeSession = null;
          }
        }

        // ── TIER 0: INCARCERATION / HOUSE ARREST / HOSPITALIZED — absolute hard stop ──
        // Incarcerated characters are CONFINED. They cannot autonomously travel, roam, visit,
        // go shopping, work (unless work-release is active), or relocate.
        // This is a valid life state — do NOT attempt to correct it, reroute, or "fix" it.
        if (char.is_jailed === true) {
          console.log(`[autonomousMovement] ${char.name}: CONFINEMENT BLOCK — incarcerated (${char.incarceration_facility_name || 'facility'})`);
          continue;
        }
        if (char.house_arrest_active === true) {
          console.log(`[autonomousMovement] ${char.name}: CONFINEMENT BLOCK — house arrest`);
          continue;
        }
        if (status === 'incarcerated' || status === 'confined' || status === 'house_arrest') {
          console.log(`[autonomousMovement] ${char.name}: CONFINEMENT BLOCK — status=${status}`);
          continue;
        }
        if (status === 'hospitalized') {
          console.log(`[autonomousMovement] ${char.name}: EMERGENCY BLOCK — hospitalized`);
          continue;
        }

        // ── TIER 1: ZERO ENERGY — PASS OUT ──────────────────────────────────
        // ── DISABLED: Exhaustion-threshold pass-out is blocked per mandatory
        // temporary shutdown. Energy may reach any value without triggering
        // pass-out. The threshold definition is retained for future restoration
        // but the execution path is blocked. Energy and awake-time values
        // continue to calculate and display normally.
        const PASSOUT_EXHAUSTION_DISABLED = true;
        if (!PASSOUT_EXHAUSTION_DISABLED && energyUrgency >= 4) {
          if (status !== 'passed_out') {
            const passOutPayload = {
              resolved_presence_status:   'passed_out',
              resolved_source_reason:     'energy_depleted_pass_out',
              energy_value:               0,
              last_arrived_time:          new Date().toISOString(),
            };
            try {
              await base44.entities.Character.update(char.id, passOutPayload);
            } catch {
              await base44.asServiceRole.entities.Character.update(char.id, passOutPayload);
            }
            moveLog.push(`${char.name}: PASSED OUT at ${char.resolved_current_location_name || 'current location'} [energy depleted]`);
            console.log(`[autonomousMovement] ⚠️ ${char.name}: PASSED OUT`);
          } else {
            console.log(`[autonomousMovement] ${char.name}: already passed_out — no change`);
          }
          continue;
        }

        // ── TIER 2: ALREADY PASSED OUT — 6-HOUR MINIMUM GUARD ───────────────
        // Energy recovering above 10 is physiological, not readiness: a passed-out
        // character must not be routed home or have presence changed until 6h from
        // last_pass_out_at, unless a medical emergency (health ≤ 15) overrides. The
        // 12h cap in simulateActiveCharacterNeeds is the MAXIMUM; the energy > 35
        // stay_lock release obeys the same guard. Do not circumvent either guard.
        if (status === 'passed_out') {
          const passOutAt = char.last_pass_out_at;
          const isMedicalEmergencyPassOut = (char.health_value ?? 80) <= 15;
          let passOutElapsedHours = 0;
          if (passOutAt) {
            passOutElapsedHours = (nowET.getTime() - new Date(passOutAt).getTime()) / 3_600_000;
          }
          const passOutProtected = passOutAt && passOutElapsedHours < 6 && !isMedicalEmergencyPassOut;

          if (passOutProtected) {
            // Passed out but protected — do not move, do not change state.
            // simulateActiveCharacterNeeds will handle the release at 6h or 12h hard cap.
            console.log(`[autonomousMovement] ${char.name}: PASS_OUT_PROTECTED — ${passOutElapsedHours.toFixed(2)}h elapsed < 6h minimum — no action`);
            continue;
          }

          // Past 6h (or no timestamp, or medical emergency) — allow home routing.
          if (energyUrgency < 4 && char.current_home_location_id) {
            const ownHome = userLocations.find(loc => loc.id === getEffectiveHomeId(char));
            if (ownHome) {
              try { await base44.asServiceRole.functions.invoke('enforceCharacterLocationPresence', { character_id: char.id, owner_email: char.owner_email, requested_presence_status: 'home', requested_location_id: ownHome.id, requested_location_type: 'home', requested_source_reason: 'pass_out_recovery', requested_timestamp: nowET.toISOString() }); } catch { /* non-fatal */ }
              moveLog.push(`${char.name} → ${ownHome.name} [PASS_OUT_RECOVERY after ${passOutElapsedHours.toFixed(1)}h]`);
              console.log(`[autonomousMovement] ✓ ${char.name}: pass-out recovery → ${ownHome.name} (${passOutElapsedHours.toFixed(1)}h elapsed)`);
            }
          }
          continue;
        }

        // ── TIER 3: SLEEP + NAP HANDLERS ─────────────────────────────────────
        // Two completely separate branches below: one for 'sleeping', one for 'napping'.
        // They use different timestamps, different duration rules, and different wake logic.
        // sleep uses last_sleep_start + 6–8h rules. nap uses last_nap_time + 3h cap.
        // The 3h nap cap is enforceStaleNapLimit's responsibility — not this handler.
        // ── NAPPING: separate handler, separate rules, separate timestamp ───────
        // Uses last_nap_time NOT last_sleep_start. 6–8h sleep rules NEVER apply here.
        // The 3h nap cap is enforceStaleNapLimit's job. This only handles early wake.
        if (status === 'napping') {
          const napStartedAt = char.last_nap_time ? new Date(char.last_nap_time) : null;
          const napDurationHours = napStartedAt ? (nowET.getTime() - napStartedAt.getTime()) / 3600000 : 0;
          const energyNow = char.energy_value ?? 0;
          // Nap ends when energy recovered (≥70) AND nap ≥ 30min. No 6h rule. No 8h rule.
          if (energyNow < 70 || napDurationHours < 0.5) {
            console.log(`[autoMove] ${char.name}: NAPPING — remain (energy=${Math.round(energyNow)}, nap=${napDurationHours.toFixed(1)}h) — 3h cap via enforceStaleNapLimit only`);
            continue;
          }
          let _napWakeAuth = null;
          try { const _ir = await base44.asServiceRole.functions.invoke('enforceCharacterLocationPresence', { character_id: char.id, owner_email: char.owner_email, requested_presence_status: 'home', requested_source_reason: 'nap_complete_energy_recovered', requested_timestamp: nowET.toISOString() }); _napWakeAuth = _ir?.data || _ir; } catch { /* non-fatal */ }
          // Only write proof records if the authority accepted/redirected/modified the wake.
          if (_napWakeAuth?.disposition === 'accepted' || _napWakeAuth?.disposition === 'redirected' || _napWakeAuth?.disposition === 'modified') {
            char.resolved_presence_status = _napWakeAuth.committed_result?.resolved_presence_status || 'home';
            // MANDATORY NAP WAKE PROOF — SleepTransition + LifeEvent (silent wake forbidden)
            try {
              await base44.asServiceRole.entities.SleepTransition.create({ character_id: char.id, character_name: char.name, owner_email: char.owner_email, transition_type: 'nap_end', from_status: 'napping', to_status: _napWakeAuth.committed_result?.resolved_presence_status || 'home', authority: 'nap_complete_energy_recovered', reason: `Nap complete — energy=${Math.round(energyNow)}, nap=${napDurationHours.toFixed(1)}h.`, timestamp: nowET.toISOString(), state_start_ref: char.last_nap_time || null, elapsed_hours: Math.round(napDurationHours * 100) / 100 });
              await base44.asServiceRole.entities.LifeEvent.create({ character_id: char.id, character_name: char.name, event_type: 'routine_positive_event', valence: 'positive', severity: 'minor', title: 'Woke up from a nap', description: `${char.name} woke up from a nap. Energy at ${Math.round(energyNow)}.`, emotional_impact: 'refreshed', triggered_by: 'life_simulation', timestamp: nowET.toISOString(), context_tags: ['nap_end', 'woke_up'] });
            } catch (proofError) { console.warn(`[autoMove] ${char.name}: nap wake proof failed (non-reverting): ${proofError.message}`); }
            console.log(`[autoMove] ✓ ${char.name}: NAPPING → woke naturally (energy=${Math.round(energyNow)}, nap=${napDurationHours.toFixed(1)}h) [proof created]`);
          } else {
            console.log(`[autoMove] ${char.name}: NAP WAKE — authority disposition=${_napWakeAuth?.disposition || 'unknown'} — no proof records written`);
          }
        }

        // ── SLEEPING: separate handler, separate rules, uses last_sleep_start ──
        // SLEEPING ONLY. The napping handler above is fully separate and already ran.
        // last_sleep_start is the authoritative sleep timer. 6–8h rules apply.
        // Employment/enrollment alone NEVER wakes. Obligation must be currently active.
        if (status === 'sleeping') {
          const nowMin3 = nowET.getHours() * 60 + nowET.getMinutes();
          const dowNow3 = nowET.getDay();
          const todayET3 = nowET.toISOString().slice(0, 10);
          // Use last_sleep_start — NEVER last_nap_time for sleeping status
          const sleepStartedAt = char.last_sleep_start ? new Date(char.last_sleep_start) : null;
          const sleepDurationHours = sleepStartedAt ? (nowET.getTime() - sleepStartedAt.getTime()) / 3600000 : 0;
          const isMedEmergency3 = (char.health_value ?? 80) <= 15;

          // WORK: shift must be currently active AND 6h minimum met (or medical emergency)
          const hasActiveWorkObligation = (() => {
            if (!char.work_start_time || !char.work_end_time) return false;
            const _isPrimaryRH = char.work_details?.is_rabbit_hole === true;
            if (!_isPrimaryRH && !char.occupation_location_id) return false;
            // A shift that records no working day records no day restriction.
            const _wd3 = Array.isArray(char.work_days) ? char.work_days : [];
            if (_wd3.length > 0 && !_wd3.includes(dowNow3)) return false;
            if (char.work_exception_status === 'called_out' && char.work_exception_date === todayET3) return false;
            const s3 = toMin(char.work_start_time), e3 = toMin(char.work_end_time);
            if (s3 === null || e3 === null) return false;
            const shiftActive = e3 < s3 ? (nowMin3 >= s3 || nowMin3 < e3) : (nowMin3 >= s3 && nowMin3 < e3);
            if (!shiftActive) return false; // shift hasn't started or already ended — do NOT wake
            if (sleepDurationHours < 6 && !isMedEmergency3) { console.log(`[autonomousMovement] ${char.name}: work shift active but 6h minimum not met (${sleepDurationHours.toFixed(2)}h) — staying asleep`); return false; }
            return true;
          })();

          // SCHOOL: session must be currently active per actual school hours (not hardcoded 8–15)
          const hasActiveSchoolObligation = (() => {
            if (char.student_status !== 'enrolled' || !char.education_location_id) return false;
            const edLoc3 = userLocations.find(l => l.id === char.education_location_id);
            let sessionActive = false;
            if (edLoc3 && edLoc3.operating_hours && edLoc3.operating_hours.length > 0) {
              const dayH = edLoc3.operating_hours.filter(h => h.day_of_week === dowNow3);
              const agH  = edLoc3.operating_hours.filter(h => h.day_of_week == null);
              sessionActive = (dayH.length > 0 ? dayH : agH).some(h => {
                const s = toMinutes(h.open_time), e = toMinutes(h.close_time);
                if (s === null || e === null) return false;
                return e < s ? (nowMin3 >= s || nowMin3 < e) : (nowMin3 >= s && nowMin3 < e);
              });
            } else {
              const edD = char.education_details || {};
              const eS = toMinutes(edD.start_time || edD.school_start_time || '');
              const eE = toMinutes(edD.end_time   || edD.school_end_time   || '');
              if (eS !== null && eE !== null) sessionActive = eE < eS ? (nowMin3 >= eS || nowMin3 < eE) : (nowMin3 >= eS && nowMin3 < eE);
            }
            if (!sessionActive) return false; // school not in session — do NOT wake
            if (sleepDurationHours < 6 && !isMedEmergency3) { console.log(`[autonomousMovement] ${char.name}: school in session but 6h minimum not met (${sleepDurationHours.toFixed(2)}h) — staying asleep`); return false; }
            return true;
          })();

          // AUTO-SET ALARM for upcoming obligation so processScheduledCharacterAlarms handles the wake
          // Only set if no alarm already scheduled. Alarm fires PREP_MINUTES before shift start.
          // Alarm time is floored to at least 6h after sleep start (canonical minimum).
          const PREP_MINUTES = 60;
          if (!char.pending_alarm_time && sleepStartedAt) {
            let alarmTargetMs = null;
            // Check upcoming work shift today
            if (Array.isArray(char.work_days) && char.work_days.includes(dowNow3) &&
                char.work_start_time &&
                (char.occupation_location_id || char.work_details?.is_rabbit_hole === true) &&
                !(char.work_exception_status === 'called_out' && char.work_exception_date === todayET3)) {
              const wsMin = toMin(char.work_start_time);
              if (wsMin !== null && wsMin > nowMin3) {
                const alarmMin = wsMin - PREP_MINUTES;
                if (alarmMin > nowMin3) {
                  const alarmEt = new Date(nowET); alarmEt.setHours(Math.floor(alarmMin / 60), alarmMin % 60, 0, 0);
                  const minAlarmMs = sleepStartedAt.getTime() + 6 * 3600000;
                  alarmTargetMs = Math.max(alarmEt.getTime(), minAlarmMs);
                }
              }
            }
            // Check upcoming school today (if no work alarm)
            if (!alarmTargetMs && char.student_status === 'enrolled' && char.education_location_id) {
              const edLoc3b = userLocations.find(l => l.id === char.education_location_id);
              let schStartMin = null;
              if (edLoc3b && edLoc3b.operating_hours && edLoc3b.operating_hours.length > 0) {
                const dH = edLoc3b.operating_hours.filter(h => h.day_of_week === dowNow3);
                const aH = edLoc3b.operating_hours.filter(h => h.day_of_week == null);
                const h0 = (dH.length > 0 ? dH : aH)[0];
                if (h0) schStartMin = toMinutes(h0.open_time);
              }
              if (schStartMin === null) { const edD2 = char.education_details || {}; schStartMin = toMinutes(edD2.start_time || edD2.school_start_time || ''); }
              if (schStartMin !== null && schStartMin > nowMin3) {
                const alarmMin = schStartMin - PREP_MINUTES;
                if (alarmMin > nowMin3) {
                  const alarmEt = new Date(nowET); alarmEt.setHours(Math.floor(alarmMin / 60), alarmMin % 60, 0, 0);
                  const minAlarmMs = sleepStartedAt.getTime() + 6 * 3600000;
                  alarmTargetMs = Math.max(alarmEt.getTime(), minAlarmMs);
                }
              }
            }
            if (alarmTargetMs) {
              const alarmIso = new Date(alarmTargetMs).toISOString();
              base44.asServiceRole.entities.Character.update(char.id, { pending_alarm_time: alarmIso }).catch(() => {});
              console.log(`[autonomousMovement] ${char.name}: AUTO-SET obligation alarm → ET ${new Date(alarmTargetMs).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hour12: true })}`);
            }
          }

          const energyNow = char.energy_value ?? 0;
          const isHealthRecovering = (char.health_value ?? 100) < 30 || (char.mental_value ?? 100) < 25;

          // Wake decision: obligation (shift/session active AND 6h met) OR natural rest complete
          const shouldWake = hasActiveWorkObligation || hasActiveSchoolObligation ||
            (energyNow >= 70 && sleepDurationHours >= 6 && !isHealthRecovering);

          if (!shouldWake) {
            console.log(`[autonomousMovement] ${char.name}: sleeping (energy=${Math.round(energyNow)}, slept=${sleepDurationHours.toFixed(1)}h, work=${hasActiveWorkObligation}, school=${hasActiveSchoolObligation})`);
            continue;
          }

          const wakeReason = hasActiveWorkObligation ? 'obligation_wake_work'
            : hasActiveSchoolObligation ? 'obligation_wake_school'
            : 'natural_wake_rested';
          // Obligation wakes preserve sleep consequences — no energy boost applied here.
          // Energy reflects actual hours recovered via simulateActiveCharacterNeeds rates.
          let _sleepWakeAuth = null;
          try { const _ir = await base44.asServiceRole.functions.invoke('enforceCharacterLocationPresence', { character_id: char.id, owner_email: char.owner_email, requested_presence_status: 'home', requested_source_reason: wakeReason, requested_timestamp: nowET.toISOString() }); _sleepWakeAuth = _ir?.data || _ir; } catch { /* non-fatal */ }
          // Only write proof records if the authority accepted/redirected/modified the wake.
          if (_sleepWakeAuth?.disposition === 'accepted' || _sleepWakeAuth?.disposition === 'redirected' || _sleepWakeAuth?.disposition === 'modified') {
            char.resolved_presence_status = _sleepWakeAuth.committed_result?.resolved_presence_status || 'home'; char.resolved_source_reason = wakeReason;
            // MANDATORY WAKE PROOF — SleepTransition + LifeEvent + CharacterMemory (silent wake forbidden)
            try {
              await base44.asServiceRole.entities.SleepTransition.create({ character_id: char.id, character_name: char.name, owner_email: char.owner_email, transition_type: 'sleep_end', from_status: 'sleeping', to_status: _sleepWakeAuth.committed_result?.resolved_presence_status || 'home', authority: wakeReason, reason: `Woke — ${wakeReason}, energy=${Math.round(energyNow)}, slept=${sleepDurationHours.toFixed(1)}h.`, timestamp: nowET.toISOString(), state_start_ref: char.last_sleep_start || null, elapsed_hours: Math.round(sleepDurationHours * 100) / 100 });
              await base44.asServiceRole.entities.LifeEvent.create({ character_id: char.id, character_name: char.name, event_type: 'routine_positive_event', valence: 'positive', severity: 'minor', title: 'Woke up', description: `${char.name} woke up. Slept ${sleepDurationHours.toFixed(1)}h. Energy at ${Math.round(energyNow)}.`, emotional_impact: wakeReason.includes('obligation') ? 'groggy' : 'rested', triggered_by: 'life_simulation', timestamp: nowET.toISOString(), context_tags: ['sleep_end', 'woke_up', wakeReason] });
              await base44.asServiceRole.entities.CharacterMemory.create({ character_id: char.id, memory_type: 'event', memory_text: `${char.name} woke up after sleeping ${sleepDurationHours.toFixed(1)}h. Energy at ${Math.round(energyNow)}.`, memory_summary: `Woke up — slept ${sleepDurationHours.toFixed(1)}h.`, importance_score: 3, permanence: 'short_term', related_character_id: char.id });
            } catch (proofError) { console.warn(`[autonomousMovement] ${char.name}: wake proof failed (non-reverting): ${proofError.message}`); }
            console.log(`[autonomousMovement] ✓ ${char.name}: woke — reason=${wakeReason}, energy=${Math.round(energyNow)}, slept=${sleepDurationHours.toFixed(1)}h [proof created]`);
          } else {
            console.log(`[autonomousMovement] ${char.name}: SLEEP WAKE — authority disposition=${_sleepWakeAuth?.disposition || 'unknown'} — no proof records written`);
          }
          // Do NOT continue — fall through to obligation dispatch (Tier 3.5+)
        }

        // (energy < 20 return-home moved below Tier 3.5 so mandatory work/school
        //  dispatch overrides it; see protectedArrival + ENERGY < 20 block after Tier 3.5)

        // ── TIER 3.5: ACTIVE WORK / SCHOOL DISPATCH ─────────────────────────
        // Runs immediately after sleep/wake evaluation, BEFORE energy or needs scoring.
        // If the character's actual schedule is active right now, send them to work/school.
        // This is the correct post-wake priority: schedule > needs.
        //
        // RULES:
        //   - Reads the character's actual fields: work_days, work_start_time, work_end_time,
        //     occupation_location_id, additional_occupation_locations, education_location_id
        //   - Does NOT hardcode 09:00–17:00
        //   - Respects work_exception_status === 'called_out' for today
        //   - If shift active AND character not already at work location → dispatch
        //   - If shift active AND character already there → preserve work_schedule reason + continue
        //   - If no shift active → fall through to existing tiers unchanged
        //
        // ENERGY RULE: Energy does NOT block work dispatch after a completed sleep window.
        // A character who just woke (adaptive_sleep_ended_wake) is considered awake-ready.
        // Energy is already at 100 for most characters after sleep; even if low it must not
        // prevent the character from going to work — energy-critical path (Tier 4) is below.
        {
          const todayET = nowET.toISOString().slice(0, 10); // YYYY-MM-DD in ET
          const nowMin  = nowET.getHours() * 60 + nowET.getMinutes();
          const dowNow  = nowET.getDay(); // 0=Sun, 6=Sat

          // ── WORK SCHEDULE CHECK ────────────────────────────────────────────
          // Each job is evaluated independently. Vacation Mode skips dispatch
          // entirely; the canonical writer also guards at_work requests.
          let workDispatchDone = false;

          // ── BUILD ORDERED JOB LIST (primary first, then additional in stored order) ──
          const orderedJobs = [];
          {
            const _isPrimaryRH = char.work_details?.is_rabbit_hole === true;
            // An established start and end ARE the schedule. Requiring a non-empty day list
            // made an undated assignment invisible to this dispatch: the character was never
            // sent to work, and the tiers below moved them home mid-shift.
            const _hasPrimarySchedule = !!(char.work_start_time && char.work_end_time);
            if (_hasPrimarySchedule) {
              if (_isPrimaryRH) {
                orderedJobs.push({ type: 'primary', isRabbitHole: true, locationName: char.occupation_location_name || 'Work' });
              } else if (char.occupation_location_id) {
                orderedJobs.push({ type: 'primary', isRabbitHole: false, locationId: char.occupation_location_id, locationName: char.occupation_location_name || 'Work' });
              }
            }
          }
          if (Array.isArray(char.additional_occupation_locations)) {
            for (const entry of char.additional_occupation_locations) {
              if (entry.location_id) {
                orderedJobs.push({ type: 'additional', isRabbitHole: false, locationId: entry.location_id, locationName: entry.location_name || 'Work', entry });
              } else if (entry.is_rabbit_hole === true) {
                orderedJobs.push({ type: 'additional', isRabbitHole: true, locationName: entry.location_name || 'Work', entry });
              }
            }
          }

          // ── EVALUATE EACH JOB INDEPENDENTLY ──────────────────────────────────
          for (const job of orderedJobs) {
            // VACATION MODE: Skip work dispatch entirely. The character remains
            // free to travel and participate normally — they fall through to the
            // existing needs/social/visit tiers below. The canonical writer
            // (enforceCharacterLocationPresence) also rejects at_work requests,
            // but skipping here prevents workDispatchDone=true from blocking the
            // character's normal movement. The underlying employment record is
            // untouched; only enforcement is suppressed.
            if (char.vacation_mode === true) break;
            // Callout guard — applies to the primary job only
            if (job.type === 'primary') {
              const hasCallout = char.work_exception_status === 'called_out' &&
                                 char.work_exception_date === todayET;
              if (hasCallout) {
                console.log(`[autonomousMovement] ${char.name}: WORK DISPATCH skipped — valid callout for ${todayET}`);
                continue;
              }
            }

            // Resolve shift for this job from its own configuration
            let shiftStart = null, shiftEnd = null, shiftDays = null;
            if (job.type === 'primary') {
              shiftStart = char.work_start_time;
              shiftEnd = char.work_end_time;
              shiftDays = char.work_days;
            } else {
              const entry = job.entry || {};
              if (job.isRabbitHole) {
                shiftStart = entry.shift_start || null;
                shiftEnd = entry.shift_end || null;
                shiftDays = entry.work_days || null;
              } else {
                // Additional linked — worker_shifts[characterId] is the authoritative schedule.
                // shift_start/shift_end on the entry are synchronized copies, not a fallback authority.
                const loc = userLocations.find(l => l.id === job.locationId);
                const locShift = loc ? loc.worker_shifts?.[char.id] : null;
                if (locShift?.start && locShift?.end) {
                  shiftStart = locShift.start;
                  shiftEnd = locShift.end;
                  shiftDays = locShift.days || null;
                }
              }
            }

            if (!shiftStart || !shiftEnd) continue;
            // A shift that records no working day records no day restriction, so it applies
            // every day — the same rule the employment resolver, the schedule authority and
            // the presence authority already use.
            const _shiftDaysNow = Array.isArray(shiftDays) ? shiftDays : [];
            if (_shiftDaysNow.length > 0 && !_shiftDaysNow.includes(dowNow)) continue;
            const sMin = toMin(shiftStart);
            const eMin = toMin(shiftEnd);
            if (sMin === null || eMin === null) continue;
            const isOvernight = eMin < sMin;
            const shiftActive = isOvernight ? (nowMin >= sMin || nowMin < eMin) : (nowMin >= sMin && nowMin < eMin);
            if (!shiftActive) continue;

            // ── DISPATCH TO THIS JOB ─────────────────────────────────────────
            if (job.isRabbitHole) {
              if (char.resolved_current_location_id === 'rabbit_hole' &&
                  char.resolved_presence_status === 'at_work' &&
                  char.resolved_current_location_name === job.locationName) {
                if (char.resolved_source_reason !== 'work_schedule') {
                  try { await base44.asServiceRole.functions.invoke('enforceCharacterLocationPresence', { character_id: char.id, owner_email: char.owner_email, requested_presence_status: 'at_work', requested_location_name: job.locationName, requested_source_reason: 'work_schedule', requested_authority: 'autonomousCharacterMovement', requested_timestamp: nowET.toISOString() }); } catch { /* non-fatal */ }
                }
                console.log(`[autonomousMovement] ${char.name}: WORK — already at ${job.locationName} (rabbit hole)`);
                workDispatchDone = true;
                break;
              } else {
                try { await base44.asServiceRole.functions.invoke('enforceCharacterLocationPresence', { character_id: char.id, owner_email: char.owner_email, requested_presence_status: 'at_work', requested_location_name: job.locationName, requested_source_reason: `work_schedule: shift ${shiftStart}–${shiftEnd}`, requested_authority: 'autonomousCharacterMovement', requested_timestamp: nowET.toISOString() }); } catch { /* non-fatal */ }
                try { await base44.asServiceRole.entities.Character.update(char.id, { travel_status: 'not_traveling', travel_destination_location_id: null, traveling_to_location_id: null, traveling_to_location_name: null }); } catch { /* non-fatal */ }
                totalMoved++;
                moveLog.push(`${char.name} → ${job.locationName} [WORK_SCHEDULE rabbit_hole]`);
                console.log(`[autonomousMovement] ✓ ${char.name}: WORK DISPATCH → ${job.locationName} (rabbit hole)`);
                workDispatchDone = true;
                break;
              }
            } else {
              const workLoc = userLocations.find(l => l.id === job.locationId);
              if (!workLoc) {
                console.warn(`[autonomousMovement] ${char.name}: WORK DISPATCH — shift active but work location id=${job.locationId} not in user scope`);
                continue;
              }
              // INSIDE A WORLD EVERY INTERNAL SPACE SHARES THE WORLD'S ID. Matching the id
              // alone said a person standing in their own apartment was already at their
              // workplace, so no movement happened and only the label changed. Being there
              // requires actually being there: the presence itself must say at work.
              if (char.resolved_current_location_id === workLoc.id && char.resolved_presence_status === 'at_work') {
                if (char.resolved_source_reason !== 'work_schedule') {
                  try { await base44.asServiceRole.functions.invoke('enforceCharacterLocationPresence', { character_id: char.id, owner_email: char.owner_email, requested_presence_status: 'at_work', requested_location_id: workLoc.id, requested_source_reason: 'work_schedule', requested_authority: 'autonomousCharacterMovement', requested_timestamp: nowET.toISOString() }); } catch { /* non-fatal */ }
                }
                console.log(`[autonomousMovement] ${char.name}: WORK — already at ${workLoc.name}`);
                workDispatchDone = true;
                break;
              } else {
                // Committed by the sole canonical writer, never written here: it is the one
                // place that verifies this job's own scheduled shift today and that the
                // actual employer's workspace is open. A closed workplace inside an open
                // property, or a day with no shift, is refused there and not dispatched.
                let _workAuthRes = null;
                try {
                  const _wir = await base44.asServiceRole.functions.invoke('enforceCharacterLocationPresence', { character_id: char.id, owner_email: char.owner_email, requested_presence_status: 'at_work', requested_location_id: workLoc.id, requested_source_reason: 'work_schedule', requested_authority: 'autonomousCharacterMovement', requested_timestamp: nowET.toISOString() });
                  _workAuthRes = _wir?.data || _wir;
                } catch (_workErr) {
                  console.warn(`[autonomousMovement] ${char.name}: WORK DISPATCH authority failed — ${_workErr.message}`);
                }
                if (['accepted', 'redirected', 'modified'].includes(_workAuthRes?.disposition)) {
                  totalMoved++;
                  moveLog.push(`${char.name} → ${workLoc.name} [WORK_SCHEDULE]`);
                  console.log(`[autonomousMovement] ✓ ${char.name}: WORK DISPATCH → ${workLoc.name}`);
                } else {
                  console.log(`[autonomousMovement] ${char.name}: WORK DISPATCH refused (${_workAuthRes?.reason || 'authority_unavailable'})`);
                }
                workDispatchDone = true;
                break;
              }
            }
          }

          if (workDispatchDone) continue;
          // SHIFT END → existing work authority sends them home
          if (char.resolved_presence_status === 'at_work') { try { await base44.asServiceRole.functions.invoke('enforceCharacterWorkSchedule', { characterId: char.id, system_mode: true }); } catch { /* retried next cycle */ } continue; }

          // ── SCHOOL SCHEDULE CHECK ──────────────────────────────────────────
          // Only for enrolled students with an assigned education_location_id.
          // Uses the education location's operating_hours via isLocationOpen(),
          // plus a fallback to character's education_details for start/end times.
          // Does NOT hardcode a universal 8AM–3PM school window.
          if (
            char.student_status === 'enrolled' &&
            char.education_location_id
          ) {
            const schoolLoc = userLocations.find(l => l.id === char.education_location_id);
            // Use location operating_hours as the primary source for school time window
            let schoolActiveNow = false;
            if (schoolLoc) {
              schoolActiveNow = isLocationOpen(schoolLoc);
            }
            // Fallback: if no location or no operating_hours, check character's education_details
            if (!schoolLoc || (!schoolLoc.operating_hours || schoolLoc.operating_hours.length === 0)) {
              const edDetails = char.education_details || {};
              const edStart = edDetails.start_time || edDetails.school_start_time || null;
              const edEnd   = edDetails.end_time   || edDetails.school_end_time   || null;
              if (edStart && edEnd) {
                const s = toMinutes(edStart);
                const e = toMinutes(edEnd);
                if (s !== null && e !== null) {
                  schoolActiveNow = e < s
                    ? (nowMin >= s || nowMin < e)
                    : (nowMin >= s && nowMin < e);
                }
              }
            }

            if (schoolActiveNow) {
              const schoolLoc = userLocations.find(l => l.id === char.education_location_id);
              if (!schoolLoc) {
                console.warn(`[autonomousMovement] ${char.name}: SCHOOL DISPATCH — enrolled but location id=${char.education_location_id} not in user scope`);
              } else if (char.resolved_current_location_id === schoolLoc.id && char.resolved_presence_status === 'at_school') {
                // The same World-level id is not proof of being in this school. Only an
                // at-school presence means the student is actually there.
                if (char.resolved_source_reason !== 'school_schedule') {
                  try { await base44.asServiceRole.functions.invoke('enforceCharacterLocationPresence', { character_id: char.id, owner_email: char.owner_email, requested_presence_status: 'at_school', requested_location_id: schoolLoc.id, requested_source_reason: 'school_schedule', requested_authority: 'autonomousCharacterMovement', requested_timestamp: nowET.toISOString() }); } catch { /* non-fatal */ }
                }
                console.log(`[autonomousMovement] ${char.name}: SCHOOL — already at ${schoolLoc.name}`);
                continue;
              } else {
                // Direct location write — NO TravelSession, NO transit phase
                await writeCharacterToDestination(base44, char, schoolLoc.id, schoolLoc.name, {
                  resolvedPresenceStatus: 'at_school',
                  resolvedLocationType: 'school',
                  resolvedSourceReason: 'school_schedule',
                  nowET,
                });
                totalMoved++;
                moveLog.push(`${char.name} → ${schoolLoc.name} [SCHOOL_SCHEDULE]`);
                console.log(`[autonomousMovement] ✓ ${char.name}: SCHOOL DISPATCH → ${schoolLoc.name}`);
                continue;
              }
            }
          }
        }
        // ── PROTECTED PROMISED-ARRIVAL GUARD ─────────────────────────────────
        // Read-only: determines whether an authoritative promised-arrival commitment
        // currently protects this character from non-emergency autonomous relocation.
        // Placed AFTER absolute safety (Tier 0: incarceration/house-arrest/hospitalization
        // and pass-out) and mandatory work/school dispatch (Tier 3.5), BEFORE every
        // non-emergency energy-return branch and ordinary autonomous movement. When
        // protected, skip all remaining autonomous relocation tiers —
        // processScheduledRelocations is the sole promised-travel executor and lifecycle
        // owner. This guard performs no movement, no commitment writes, no status
        // transitions; it only reads CharacterCommitment + the character's authoritative
        // pending-relocation fields.
        const protectedArrival = await getProtectedArrivalCommitment(base44, char);
        if (protectedArrival) {
          console.log(`[autonomousMovement] ${char.name}: PROTECTED ARRIVAL — commitment ${protectedArrival.id} (status=${protectedArrival.status} → ${protectedArrival.destination_location_name || protectedArrival.destination_location_id}) — autonomous relocation skipped`);
          skippedLog.push(`${char.name}: protected promised arrival (→ ${protectedArrival.destination_location_name || protectedArrival.destination_location_id})`);
          continue;
        }

        // ── ENERGY < 20 RETURN-HOME (yields to protected arrival) ──────────
        // Critically tired: return home so simulateActiveCharacterNeeds can write
        // sleep. Yields to a non-interruptible promised arrival. autonomousCharacterMovement
        // never writes sleeping — that is owned by simulateActiveCharacterNeeds at energy ≤ 20.
        {
          const homeId = getEffectiveHomeId(char);
          const atHome = homeId && char.resolved_current_location_id === homeId;
          const alreadySleeping = char.resolved_presence_status === 'sleeping' || char.resolved_presence_status === 'napping';
          const energyVal = char.energy_value ?? 75;
          if (!alreadySleeping && homeId && !atHome && energyVal < 20) {
            const sleepHome = userLocations.find(loc => loc.id === homeId);
            if (sleepHome && char.resolved_current_location_id !== sleepHome.id) {
              await writeCharacterToDestination(base44, char, sleepHome.id, sleepHome.name, {
                resolvedPresenceStatus: 'home',
                resolvedLocationType: 'home',
                resolvedSourceReason: `energy_low_return_home_sleep energy(${Math.round(energyVal)})`,
                nowET,
              });
              totalMoved++;
              moveLog.push(`${char.name} → ${sleepHome.name} [TIRED_RETURN_HOME energy=${Math.round(energyVal)}]`);
              console.log(`[autonomousMovement] ✓ ${char.name}: tired, returning home to sleep (energy=${Math.round(energyVal)})`);
              continue;
            }
          }
        }

        // ── PRE-SHIFT RETURN-HOME: route home when work/school within 8 hours ──
        // A character with a shift starting within 8 hours should return home
        // so they can rest, prepare, and avoid being far from the work location.
        // This fires BEFORE Tier 4 critical energy to ensure schedule-aware routing.
        {
          const todayET4 = nowET.toISOString().slice(0, 10);
          const dowNow4 = nowET.getDay();
          const nowMin4 = nowET.getHours() * 60 + nowET.getMinutes();
          const homeId4 = getEffectiveHomeId(char);
          const atHome4 = homeId4 && char.resolved_current_location_id === homeId4;
          const alreadyAtWork4 = char.resolved_presence_status === 'at_work';
          const alreadySleeping4 = char.resolved_presence_status === 'sleeping' || char.resolved_presence_status === 'napping';
          
          if (!atHome4 && !alreadyAtWork4 && !alreadySleeping4 && homeId4 && 
              !char.is_jailed && !char.house_arrest_active &&
              char.resolved_presence_status !== 'incarcerated' &&
              char.resolved_presence_status !== 'confined' &&
              char.resolved_presence_status !== 'house_arrest') {
            let preShiftMinutes = null; // minutes until shift start
            
            // Check primary work shift
            if (char.work_start_time && char.occupation_location_id) {
              // A shift that records no working day records no day restriction.
              const _wd4 = Array.isArray(char.work_days) ? char.work_days : [];
              const hasCallout4 = char.work_exception_status === 'called_out' && char.work_exception_date === todayET4;
              if (!hasCallout4) {
                // Check today's shift
                if (_wd4.length === 0 || _wd4.includes(dowNow4)) {
                  const shiftStartMin = toMin(char.work_start_time);
                  if (shiftStartMin !== null && shiftStartMin > nowMin4) {
                    const minsToShift = shiftStartMin - nowMin4;
                    if (minsToShift <= 8 * 60) preShiftMinutes = minsToShift;
                  }
                }
                // Check tomorrow's shift (for late-night characters)
                if (preShiftMinutes === null) {
                  const tomorrowDow = (dowNow4 + 1) % 7;
                  if (_wd4.length === 0 || _wd4.includes(tomorrowDow)) {
                    const shiftStartMin = toMin(char.work_start_time);
                    if (shiftStartMin !== null) {
                      const minsToTomorrowShift = (24 * 60 - nowMin4) + shiftStartMin;
                      if (minsToTomorrowShift <= 8 * 60) preShiftMinutes = minsToTomorrowShift;
                    }
                  }
                }
              }
            }
            
            // Check school — use authoritative education_location operating_hours
            // Same source as Tier 3.5 school dispatch. No heuristic fallback.
            if (preShiftMinutes === null && char.student_status === 'enrolled' &&
                char.education_location_id) {
              const edLoc = userLocations.find(l => l.id === char.education_location_id);
              if (edLoc) {
                // Primary: operating_hours for today
                const dowNow4 = nowET.getDay();
                const todayHours = (edLoc.operating_hours || []).filter(h => h.day_of_week === dowNow4);
                if (todayHours.length > 0) {
                  for (const h of todayHours) {
                    const schStartMin = toMin(h.open_time);
                    if (schStartMin !== null && schStartMin > nowMin4) {
                      const minsToSchool = schStartMin - nowMin4;
                      if (minsToSchool <= 8 * 60) {
                        preShiftMinutes = minsToSchool;
                        break;
                      }
                    }
                  }
                }
                // Fallback: education_details on character
                if (preShiftMinutes === null) {
                  const edDetails = char.education_details || {};
                  const edStart = edDetails.start_time || edDetails.school_start_time || null;
                  if (edStart) {
                    const schStartMin = toMin(edStart);
                    if (schStartMin !== null && schStartMin > nowMin4) {
                      const minsToSchool = schStartMin - nowMin4;
                      if (minsToSchool <= 8 * 60) {
                        preShiftMinutes = minsToSchool;
                      }
                    }
                  }
                }
              }
            }
            
            if (preShiftMinutes !== null) {
              const returnHome = userLocations.find(loc => loc.id === homeId4);
              if (returnHome && char.resolved_current_location_id !== returnHome.id) {
                await writeCharacterToDestination(base44, char, returnHome.id, returnHome.name, {
                  resolvedPresenceStatus: 'home',
                  resolvedLocationType: 'home',
                  resolvedSourceReason: `pre_shift_return_home: shift in ${Math.round(preShiftMinutes / 60)}h`,
                  nowET,
                });
                totalMoved++;
                moveLog.push(`${char.name} → ${returnHome.name} [PRE_SHIFT_RETURN shift in ${Math.round(preShiftMinutes / 60)}h]`);
                console.log(`[autonomousMovement] ✓ ${char.name}: pre-shift return home — shift in ${Math.round(preShiftMinutes / 60)}h`);
                if (totalMoved >= MAX_MOVES_PER_RUN) {
                  return Response.json({ success: true, users_processed: Object.keys(byUser).length, characters_moved: totalMoved, moves: moveLog, blocked_with_reason: blockedLog, skipped: skippedLog.length, capped: true, timestamp: new Date().toISOString() });
                }
                continue;
              }
            }
          }
        }
        // END PRE-SHIFT RETURN-HOME

        // ── TIER 4: CRITICAL ENERGY (< 25) — force home regardless of toggle ─
        // Not at pass-out level but critically low. Must go home NOW.
        // Overrides stay-lock and toggle. Yields to a protected promised arrival.
        if (energyUrgency >= 3 && char.current_home_location_id) {
          const ownHome = userLocations.find(loc => loc.id === getEffectiveHomeId(char));
          if (ownHome && char.resolved_current_location_id !== ownHome.id) {
            // ── ONE TRUTH: Route critical-energy return home through the authority ──
            await writeCharacterToDestination(base44, char, ownHome.id, ownHome.name, {
              resolvedPresenceStatus: 'home',
              resolvedLocationType: 'home',
              resolvedSourceReason: 'energy_critical_return_home',
              nowET,
            });
            totalMoved++;
            moveLog.push(`${char.name} → ${ownHome.name} [ENERGY_CRITICAL] energy(${Math.round(vals.energy)})`);
            console.log(`[autonomousMovement] ✓ ${char.name}: critical energy → ${ownHome.name}`);
          } else if (ownHome) {
            console.log(`[autonomousMovement] ${char.name}: critical energy, already home`);
          }
          continue;
        }

        // ── TIER 5: PRESENCE STAY LOCK VALIDATION ────────────────────────────
        // Inline validator — no network call per character.
        // Observes authoritative state; does NOT duplicate sleep/work/school logic.
        // An explicitly established activity block governs that visit on its own terms: once
        // it has run its course the ordinary visit length does not start a second, competing
        // wait behind it.
        let explicitDurationGoverned = false;
        if (char.presence_stay_lock === true) {
          const lockResult = validateStayLock(char, nowET);
          const { shouldRespectLock, shouldReleaseLock, releaseReason, proof } = lockResult;
          if (lockResult.lockReason === 'established_activity_block') explicitDurationGoverned = true;

          if (shouldReleaseLock) {
            console.log(`[autonomousMovement] ${char.name}: Releasing presence_stay_lock. Reason: ${releaseReason}. Proof: ${proof}`);
            // ── ONE TRUTH: Route lock release through the authority ──
            try { await base44.asServiceRole.functions.invoke('enforceCharacterLocationPresence', { character_id: char.id, owner_email: char.owner_email, requested_lock_release: true, requested_source_reason: `lock_release_${releaseReason || 'auto'}`, requested_authority: 'autonomousCharacterMovement', requested_timestamp: nowET.toISOString() }); } catch { /* non-fatal */ }
            char.presence_stay_lock = false;
          } else if (shouldRespectLock) {
            console.log(`[autonomousMovement] ${char.name}: STAY_LOCK active — skipping autonomous movement. Proof: ${proof}`);
            skippedLog.push(`${char.name}: STAY_LOCK active (${lockResult.lockReason || 'legacy'})`);
            continue;
          }
        }

        // ── TIER 6: AUTONOMOUS TRAVEL TOGGLE ─────────────────────────────────
        // Self-care is never suspended by the user's presence — this run continues whether
        // the user is using the app, in a Scene, or away. Only the user's own autonomous
        // travel setting limits ordinary (non-urgent) movement, exactly as before.
        const topNeedCheck = highestUrgencyEntry(vals);
        if (!autonomousTravelEnabled && topNeedCheck.urgency < 2) {
          skippedLog.push(`${char.name}: autonomous travel OFF, needs not urgent enough`);
          continue;
        }

        // ── HARD BLOCKS (schedule-based) ─────────────────────────────────────
        if (
          reason === 'work_schedule'   ||
          reason === 'school_schedule' ||
          reason === 'praying_at_home'
        ) {
          console.log(`[autonomousMovement] ${char.name}: HARD BLOCK (${reason || status})`);
          continue;
        }

        // ── COMMITMENT DESTINATION LOCK ───────────────────────────────────────
        // If character has an active commitment-driven TravelSession (interruption_allowed=false),
        // do NOT start any needs-based travel. The character has already made an autonomous decision.
        // This check covers the case where the session was created but Tier -1 did not catch it
        // (e.g., session just became active after this loop iteration loaded char).
        {
          const lockedSessions = await base44.asServiceRole.entities.TravelSession.filter({
            owner_email: char.owner_email,
            character_id: char.id,
            route_status: 'in_transit',
          }, null, 5).catch(() => []);
          const hasLockedCommitment = (lockedSessions || []).some(s =>
            s.interruption_allowed === false || s.travel_source === 'promise'
          );
          if (hasLockedCommitment) {
            const locked = lockedSessions.find(s => s.interruption_allowed === false || s.travel_source === 'promise');
            console.log(`[autonomousMovement] ${char.name}: COMMITMENT DESTINATION LOCKED → ${locked?.destination_location_name} — needs-based travel blocked`);
            skippedLog.push(`${char.name}: commitment-locked (→ ${locked?.destination_location_name})`);
            continue;
          }
        }

        // ── PROMISED-ARRIVAL GUARD (formerly Tier 6.5 executor) ──────────────
        // The promised-arrival guard now lives ABOVE the energy-return branches
        // (directly after Tier 3.5 work/school dispatch). autonomousCharacterMovement
        // no longer executes or completes promised travel — it does not dispatch to
        // the commitment destination, mark commitments arrived, or write completed_at.
        // processScheduledRelocations is the sole promised-travel executor and
        // lifecycle owner. See getProtectedArrivalCommitment + the guard above.

        // ── PRELOAD HOUSEHOLD INVENTORY + FINANCIAL DATA FOR SCORING ─────────
        // These are used by scoreLocation() for inventory-driven grocery and
        // affordability-aware destination scoring.
        await preloadHouseholdAndFinancial(base44, char, userLocations);

        // ── READ FULL NEEDS + DECIDE IF MOVEMENT IS REQUIRED ─────────────────
        const top = highestUrgencyEntry(vals);

        let shouldAttempt = false;
        let isMandatory = false;

        // ── PREVENTATIVE ACTION, NOT ONLY RESCUE ─────────────────────────────
        // Urgency is the fallback for when ordinary fulfilment was not enough — never the
        // entry condition for needs-driven movement. A developing need the place they are
        // standing in cannot answer is acted on now, while it is still recoverable; waiting
        // for it to become urgent is what turns a missed opportunity into a hospitalisation.
        // No threshold changes: the same established evaluation simply acts earlier.
        // A developing need is evaluated AS ITSELF, at its real value. It is never re-labelled
        // as urgent to get it through the check, and every need the character is carrying is
        // considered together — hunger and social can point at one outing, mental and social at
        // a trusted person, hygiene and comfort at going home.
        const placeTheyAreIn = userLocations.find(l => l.id === char.resolved_current_location_id) || null;
        const developingKeys = needsAtLeast(vals, 1).map((n) => n.key);
        let unservedDevelopingNeed = false;
        if (developingKeys.length > 0) {
          const probe = satisfactionQuality(char, vals, placeTheyAreIn, { needs: developingKeys });
          unservedDevelopingNeed = !placeTheyAreIn || probe.quality === 'no_location'
            || (probe.per_need || []).some((pn) => pn.quality === 'not');
        }

        // ── ORDINARY VISIT DURATION ───────────────────────────────────────────
        // Three hours from the arrival that actually happened at this establishment. During
        // it the person stays and continues what they came to do; only OPTIONAL movement is
        // held back. A developing need this place cannot answer, an urgent need, a shift, a
        // sleep obligation, a closure, a commitment or the user's own direction all still
        // move them — a visit is a stay, never a confinement, and never a pause in their care.
        // Being at their own home is not a visit, and an explicitly established activity has
        // already governed its own duration — neither leaves the ordinary visit in force.
        // The stated block is still the authority after its lock has been released.
        const onOrdinaryVisit = !explicitDurationGoverned
          && !atOwnHome(char, placeTheyAreIn)
          && withinDefaultVisit(char, nowET.getTime())
          && !(await hasExplicitActivityVisit(base44, char));

        // The most consequential need decides how urgent this is — by its own scale, never by
        // whichever bar happens to sit lowest.
        if (top.level >= 2) {
          shouldAttempt = true;
          isMandatory = true;
        } else if (top.level === 1) {
          shouldAttempt = unservedDevelopingNeed || (!onOrdinaryVisit && Math.random() < 0.50);
        } else {
          shouldAttempt = !onOrdinaryVisit && Math.random() < 0.25;
        }

        if (!shouldAttempt) {
          const why = onOrdinaryVisit ? 'still on their ordinary visit' : 'all needs OK';
          console.log(`[autonomousMovement] ${char.name}: skipping — ${why}`);
          skippedLog.push(`${char.name}: ${why}`);
          continue;
        }

        // ── TRAVEL DISPLAY INTEGRITY: clear orphaned travel_status ──────────────
        // If character shows travel_status but has NO valid active TravelSession,
        // the Home/Travel/Chat UI will show "Traveling to…" with no proof (no status bar,
        // no ETA, no progress, no map movement). This is a one-truth/one-presence violation.
        // Clear it now so the character's presence displays correctly.
        const travelingStates = ['traveling_to_work', 'traveling_to_school', 'traveling_to_destination', 'traveling'];
        if (travelingStates.includes(char.travel_status)) {
          const orphanCheck = await base44.asServiceRole.entities.TravelSession.filter({
            owner_email: char.owner_email,
            character_id: char.id,
            route_status: 'in_transit',
          }, null, 1).catch(() => []);
          if (!orphanCheck || orphanCheck.length === 0) {
            // No valid session — this travel_status is orphaned. Clear it.
            console.warn(`[autonomousMovement] ${char.name}: ORPHANED travel_status="${char.travel_status}" with no active TravelSession — clearing display flags`);
            try {
              await base44.entities.Character.update(char.id, {
                travel_status: 'not_traveling',
                traveling_to_location_id: null,
                traveling_to_location_name: null,
                travel_destination_location_id: null,
              });
            } catch {
              await base44.asServiceRole.entities.Character.update(char.id, {
                travel_status: 'not_traveling',
                traveling_to_location_id: null,
                traveling_to_location_name: null,
                travel_destination_location_id: null,
              }).catch(() => {});
            }
            blockedLog.push(`${char.name}: cleared orphaned travel_status="${char.travel_status}" (no matching TravelSession)`);
          }
        }

        // ── FILTER OUT CLOSED LOCATIONS ───────────────────────────────────────
        const openLocations = userLocations.filter(loc => isLocationOpen(loc));

        // ── GROCERY ELIGIBILITY GATE ────────────────────────────────────────
        // Grocery stores, bodegas, supermarkets, convenience stores, and food
        // markets are purchase destinations, NOT social/hangout/leisure venues.
        // They are only eligible when the character has an actual grocery need
        // (inventory low or empty). Otherwise they are excluded from the
        // candidate pool entirely — not just penalized.
        //
        // This is an eligibility gate, not a scoring preference.
        // A grocery location that is not eligible CANNOT be selected, regardless
        // of other scoring inputs.
        const inventoryData = char._householdInventory;
        const needsGroceryRun = inventoryData && 
          inventoryData.inventoryLevel !== 'none' && (
          inventoryData.inventoryLevel === 'empty' ||
          inventoryData.inventoryLevel === 'critical' ||
          inventoryData.inventoryLevel === 'low'
        );
        // ── VACATION MODE LOCATION AUTHORITY + DESTINATION EXCLUSION ──────────
        // Two rules applied at the shared destination-selection point:
        //
        // 1. DESTINATION TYPE EXCLUSION (always applies): location_type "destination"
        //    is excluded from ordinary needs-based travel. A Destination becomes
        //    eligible ONLY with Vacation Mode ON and explicitly selected.
        // 2. VACATION LOCATION RESTRICTION (Vacation Mode ON only): selection is
        //    restricted to vacation_location_ids; the permanent home is NOT eligible
        //    unless included. Prevents ordinary need/routine logic from selecting a
        //    normal location while on vacation.
        // With Vacation Mode OFF only rule 1 applies; all normal locations stay eligible.
        const _vacationModeOn = char.vacation_mode === true;
        const _vacIds = Array.isArray(char.vacation_location_ids) ? char.vacation_location_ids : [];
        // ── THE PLACE THEY LEGITIMATELY OCCUPY CONTAINS THEIR MOVEMENT ────────
        // For a Destination World's residents and legitimate guests, that World is where
        // life happens: its own establishments are the candidate set, and another World's
        // is not, however well it scores. Applied before scoring and selection, because
        // randomness may never authorize an ineligible place. Authorized departures use
        // their own pathways and are untouched.
        const _occupyingWorld = userLocations.find(l => l.id === char.resolved_current_location_id) || null;
        const _homeWorld = userLocations.find(l => l.id === getEffectiveHomeId(char)) || null;
        const _containingDestinationWorld =
          (_homeWorld && !_vacationModeOn && _homeWorld.location_type === 'destination' && characterLivesIn(char, _homeWorld))
            ? _homeWorld
            : (_occupyingWorld && _occupyingWorld.location_type === 'destination'
                && (characterLivesIn(char, _occupyingWorld) || (_vacationModeOn && _vacIds.includes(_occupyingWorld.id)))
                ? _occupyingWorld
                : null);

        const eligibleLocations = openLocations.filter(loc => {
          // Rule 0: the occupied Destination World is the whole candidate set — leaving it
          // is an authorized departure, never an ordinary needs-based choice.
          if (_containingDestinationWorld && loc.id !== _containingDestinationWorld.id) return false;
          // Rule 1: Destination type exclusion — for a genuine travel-only Destination.
          // A World is a lived-in place (people live, work and visit inside it), so it is
          // never excluded here. Judging it by location_type alone removed every World from
          // ordinary travel, which is why their residents never went anywhere.
          // A Destination belongs to the people who actually live there and to those
          // legitimately staying there. Being SHAPED like a World is not a residence — that
          // reading treated a Destination World as lived-in for every character, so an
          // ordinary need could pick one because of a beach or a restaurant inside it.
          // Residency is this character's own established link, and every internal
          // establishment inherits the parent's restriction with it.
          if (loc.location_type === 'destination'
            && !characterLivesIn(char, loc)
            && !(_vacationModeOn && _vacIds.includes(loc.id))) return false;
          // Rule 2: Vacation Location restriction
          if (_vacationModeOn && _vacIds.length > 0) {
            if (!_vacIds.includes(loc.id)) return false;
          }
          // Existing grocery eligibility gate
          if (loc.category !== 'grocery') return true;
          return !!needsGroceryRun;
        });
        // The set eligibility produced, before scoring or randomness touched it.
        console.log(`[autonomousMovement] ${char.name}: eligible destinations (${eligibleLocations.length}): ${eligibleLocations.map(l => `${l.name}[${l.id}]`).join(' | ') || 'none'}`);

        // ── LOW ENERGY (urgent, < 50) → route home via travel session ────────
        // No teleport — initiate transit to home. processTravelArrivals delivers them.
        // Yields to a protected promised arrival.
        // Uses getEffectiveHomeId to respect Vacation Home when Vacation Mode is ON.
        const _effHomeId = getEffectiveHomeId(char);
        if (energyUrgency >= 2 && _effHomeId) {
        const ownHome = userLocations.find(loc => loc.id === _effHomeId);
        if (ownHome && char.resolved_current_location_id !== ownHome.id) {
          await writeCharacterToDestination(base44, char, ownHome.id, ownHome.name, {
            resolvedPresenceStatus: 'home',
            resolvedLocationType: 'home',
            resolvedSourceReason: `energy_urgent_return_home energy(${Math.round(vals.energy)})`,
            nowET,
          });
          totalMoved++;
          moveLog.push(`${char.name} → ${ownHome.name} [ENERGY_URGENT_HOME] energy(${Math.round(vals.energy)})`);
          console.log(`[autonomousMovement] ✓ ${char.name}: energy urgent → home ${ownHome.name}`);
          continue;
        }
          if (ownHome && char.resolved_current_location_id === ownHome.id) {
            console.log(`[autonomousMovement] ${char.name}: low energy, already home`);
            continue;
          }
        }

        // ── A ROUTINE IS NOT A NEED ───────────────────────────────────────────
        // A person also lives their own life: a rehearsal for a show they are preparing, a
        // shift at the piano, the laundromat they always use. None of that waits for a need
        // to fall. Offered only to someone awake, free of an obligation, not locked where
        // they stand and not already out on their own errand. A built venue serving some
        // unrelated activity does not cancel it — the outing is the character's business,
        // not the venue's — and the named place is committed through the same authority as
        // every other move, so it is a real arrival, never a status change.
        // The clock their own day is read by — World Time where they are inside a World that
        // has one, otherwise their Application Time, otherwise Eastern. Read once here and
        // reused by both the outing and the needs-driven destination naming.
        const clockCtx = characterClock(char, _timeAuthorities || (_timeAuthorities = await loadTimeAuthorities(base44)), userLocations);
        const _freeForOwnLife = char.resolved_presence_status !== 'at_work'
          && char.resolved_presence_status !== 'at_school'
          && char.resolved_location_type !== 'rabbit_hole'
          && char.presence_stay_lock !== true
          && !['sleeping', 'napping', 'passed_out', 'hospitalized'].includes(char.resolved_presence_status || '');
        if (!isMandatory && _freeForOwnLife && Math.random() < 0.30) {
          const outing = await chooseEstablishedOuting(base44, char, vals, userLocations, {
            now: nowET,
            clock: clockCtx.clock,
            clockLabel: clockCtx.clock_label,
            worldName: clockCtx.world_name,
          });
          if (outing) {
            const wentOut = await writeCharacterToDestination(base44, char, outing.location_id || 'rabbit_hole', outing.destination_name, {
              resolvedPresenceStatus: 'visiting',
              resolvedLocationType: outing.location_id ? 'visit' : 'rabbit_hole',
              resolvedSourceReason: `established_routine: ${outing.activity}`,
              nowET,
              requestedLocationName: outing.destination_name,
            });
            if (!wentOut) {
              blockedLog.push(`${char.name}: commit to ${outing.destination_name} was not accepted — routine activity not recorded`);
              continue;
            }
            // What they went to do — the authority the Life Needs pass reads to apply the
            // effects of the activity itself rather than of a venue's name.
            await base44.asServiceRole.entities.Character
              .update(char.id, { current_activity: outing.activity })
              .catch(() => {});
            totalMoved++;
            moveLog.push(`${char.name} → ${outing.destination_name} [ROUTINE] ${outing.activity}`);
            console.log(`[autonomousMovement] ✓ ${char.name} → ${outing.destination_name} (own routine: ${outing.activity})`);
            if (totalMoved >= MAX_MOVES_PER_RUN) {
              console.log(`[autonomousMovement] MAX_MOVES_PER_RUN (${MAX_MOVES_PER_RUN}) reached — stopping run`);
              return Response.json({ success: true, users_processed: Object.keys(byUser).length, characters_moved: totalMoved, moves: moveLog, blocked_with_reason: blockedLog, skipped: skippedLog.length, capped: true, timestamp: new Date().toISOString() });
            }
            continue;
          }
        }

        // ── CURRENT-LOCATION SATISFACTION CHECK (REPAIRED) ─────────────────
        // Uses satisfactionQuality() — evaluates ALL urgent needs at current loc.
        // Returns quality level: fully/partially/weakly/not.
        // This is a FACTOR in stay-vs-travel, NOT a hard block.
        const currentLoc = userLocations.find(l => l.id === char.resolved_current_location_id);
        // Where they actually are. Standing in the World's restaurant is not standing in the
        // World's own generic category, so what their surroundings can give them is read from
        // the space they occupy. The record itself stays the authority for eligibility below.
        const currentPlaceView = effectivePlaceView(currentLoc, char);
        const sat = currentLoc ? satisfactionQuality(char, vals, currentPlaceView) : { quality: 'no_location', detail: 'No current location' };

        // ── INVALID DESTINATION PRESENCE — PRESENCE IS NOT PERMISSION ──────
        // A character sitting at a Destination they are not eligible for (placed
        // by a prior bypass) must NOT be treated as authorized to stay. Force a
        // move so the existing authoritative behavior reconciles the placement.
        // selectBestLocation picks from eligibleLocations (which excludes the
        // ineligible Destination), so the character is relocated to a valid spot.
        // A World is a lived-in place, not a restricted Destination — someone standing in a
        // World is not sitting somewhere they are ineligible for, so they are never evicted
        // from it by this check.
        const _currentVenueTypes = currentLoc?.venue_types || [];
        const _currentIsLivedIn = _currentVenueTypes.includes('world')
          || _currentVenueTypes.includes('shared_residence')
          || ['city', 'town', 'village', 'neighborhood', 'district', 'slum', 'state', 'country', 'campus']
            .includes(currentLoc?.parent_location_type || '');
        // The same residency rule decides presence: a character standing in a Destination they
        // have no claim to is not "settled there" — it is an invalid presence, corrected now.
        const _invalidDestPresence = currentLoc && currentLoc.location_type === 'destination'
          && !characterLivesIn(char, currentLoc)
          && !(_vacationModeOn && _vacIds.includes(currentLoc.id));

        if (!_invalidDestPresence && sat.quality !== 'not' && sat.quality !== 'no_need' && sat.quality !== 'no_location') {
          const stayProb = computeStayProbability(char, vals, currentPlaceView, nowET, sat);
          const roll = Math.random();
          if (roll < stayProb) {
            console.log(`[autonomousMovement] ${char.name}: staying — sat=${sat.quality} (${sat.detail}) stayProb=${(stayProb*100).toFixed(0)}%, roll=${(roll*100).toFixed(0)}%)`);
            skippedLog.push(`${char.name}: staying — sat=${sat.quality} at ${currentLoc.name} (stayProb=${(stayProb*100).toFixed(0)}%)`);
            continue;
          }
          console.log(`[autonomousMovement] ${char.name}: traveling — sat=${sat.quality} but stayProb=${(stayProb*100).toFixed(0)}%, roll=${(roll*100).toFixed(0)}% — personality/combined pressures override`);
        }
        if (_invalidDestPresence) {
          console.log(`[autonomousMovement] ${char.name}: invalid Destination presence (${currentLoc.name}) — forcing relocation`);
          moveLog.push(`${char.name}: invalid Destination presence (${currentLoc.name}) — relocating`);
        }

        // ── SELECT BEST LOCATION ──────────────────────────────────────────────
        const bestLocation = selectBestLocation(eligibleLocations, char, vals, nowET);

        if (!bestLocation) {
          // Every developing need is a reason the built world may not serve them — not only
          // the urgent ones. A need at level 1 is precisely when preventative action still
          // works, so it is a legitimate reason to name a real destination.
          const urgentNeeds = Object.entries(vals)
            .filter(([k, v]) => urgencyLevel(v, k) >= 1)
            .map(([k, v]) => `${k}(${Math.round(v)})`)
            .join(', ');

          // ── NO BUILT PLACE FITS — THE WORLD DOES NOT END AT THE MAP ──────────
          // The absence of a constructed location must not stop a person with a real need
          // from living their life. Their own context names where they go, and the move is
          // committed through the same authority as every other move, as a rabbit hole:
          // no built location is created to accommodate it, and nothing is added to a list.
          const contextual = urgentNeeds
            ? await chooseContextualRabbitHole(base44, char, top, userLocations, {
              clock: clockCtx.clock,
              clockLabel: clockCtx.clock_label,
              worldName: clockCtx.world_name,
            })
            : null;
          if (contextual?.destination_name) {
            const named = await writeCharacterToDestination(base44, char, 'rabbit_hole', contextual.destination_name, {
              resolvedPresenceStatus: 'visiting',
              resolvedLocationType: 'rabbit_hole',
              resolvedSourceReason: `autonomous_context: ${top?.key || 'need'}(${Math.round(top?.value ?? 0)})`,
              nowET,
              requestedLocationName: contextual.destination_name,
            });
            if (!named) {
              blockedLog.push(`${char.name}: commit to ${contextual.destination_name} was not accepted — activity not recorded`);
              continue;
            }
            // What they went there to do — the authority the Life Needs pass reads to apply
            // the effects of the activity itself, rather than of a venue's name.
            if (contextual.activity) {
              await base44.asServiceRole.entities.Character
                .update(char.id, { current_activity: contextual.activity })
                .catch(() => {});
            }
            totalMoved++;
            const rhMsg = `${char.name} → ${contextual.destination_name} [RABBIT_HOLE] needs: ${urgentNeeds || top?.key || 'unknown'}`;
            moveLog.push(rhMsg);
            console.log(`[autonomousMovement] ✓ ${rhMsg}`);
            if (totalMoved >= MAX_MOVES_PER_RUN) {
              console.log(`[autonomousMovement] MAX_MOVES_PER_RUN (${MAX_MOVES_PER_RUN}) reached — stopping run`);
              return Response.json({ success: true, users_processed: Object.keys(byUser).length, characters_moved: totalMoved, moves: moveLog, blocked_with_reason: blockedLog, skipped: skippedLog.length, capped: true, timestamp: new Date().toISOString() });
            }
            continue;
          }

          const msg = `${char.name}: URGENT [${urgentNeeds}] — NO valid location in scope`;
          blockedLog.push(msg);
          console.warn(`[autonomousMovement] BLOCK: ${msg}`);
          continue;
        }

        // ── ALREADY THERE — no-op ───────────────────────────────────────────
        // The SPACE decides, not the shared id. Inside a World the residence, the restaurant
        // and the rooftop all share the World's own id, so the person already in the
        // residence is still only "already there" when the chosen destination is the space
        // they are actually standing in. Any other space is a real outing.
        const bestSpace = bestInternalSpace(bestLocation, char, vals, nowET, scoreLocation);
        if (char.resolved_current_location_id === bestLocation.id) {
          const standingInThatSpace = !bestSpace || (
            char.presence_space_id === bestSpace.spaceId &&
            char.presence_space_location_id === bestLocation.id
          );
          if (standingInThatSpace) {
            console.log(`[autonomousMovement] ${char.name}: already at ${bestLocation.name}`);
            continue;
          }
          const entered = await writeCharacterToDestination(base44, char, bestLocation.id, bestLocation.name, {
            resolvedPresenceStatus: 'visiting',
            resolvedLocationType: 'visit',
            resolvedSourceReason: 'autonomous_needs_driven',
            nowET,
            spaceId: bestSpace.spaceId,
            spaceName: bestSpace.spaceName,
          });
          // Nothing about an arrival exists until the authority says the arrival happened.
          if (!entered) {
            blockedLog.push(`${char.name}: entry into ${bestSpace.spaceName || bestLocation.name} was not accepted — no activity, benefit or purchase applied`);
            continue;
          }
          // The establishment they walked into is where the arrival happened: what they are
          // doing there, and the established benefit of a trip made for care.
          await applyInternalArrival(base44, char, bestLocation, bestSpace, top);
          // Eating or drinking inside the World is still eating out — the venue decides, not
          // the property id it shares with their own residence.
          triggerSpendingForDestination(base44, char, bestLocation.id, bestSpace.spaceName || bestLocation.name, bestSpace.category, `autonomous_needs: ${top.key}(${Math.round(top.value)})`, top.key, { internalVenue: true });
          totalMoved++;
          moveLog.push(`${char.name} → ${bestSpace.spaceName || bestLocation.name} [AUTONOMOUS within World] needs: ${top.key}(${Math.round(top.value)})`);
          console.log(`[autonomousMovement] ✓ ${char.name}: left residence for ${bestSpace.spaceName || bestLocation.name}`);
          continue;
        }

        // ── DECLARE finalLocation EARLY so correction lock and home protection can both assign it ──
        let finalLocation = bestLocation;

        // ── CORRECTION LOCK: Do not move character back to a recently-corrected-FROM location ──
        // If the character has a correction lock active and the destination matches the
        // location they were just corrected away from, block the move.
        if (char.location_correction_locked_until && char.location_correction_previous_id) {
          const lockUntil = new Date(char.location_correction_locked_until);
          if (nowET < lockUntil && finalLocation.id === char.location_correction_previous_id) {
            const msg = `${char.name}: CORRECTION_LOCK blocked return to "${finalLocation.name}" — lock expires ${lockUntil.toISOString()}`;
            blockedLog.push(msg);
            console.warn(`[autonomousMovement] CORRECTION_LOCK: ${msg}`);
            // Re-select excluding the locked location
            const nonLockedOpen = eligibleLocations.filter(loc => loc.id !== char.location_correction_previous_id);
            const lockFallback = selectBestLocation(nonLockedOpen, char, vals, nowET);
            if (!lockFallback) {
              skippedLog.push(`${char.name}: correction lock active, no valid fallback`);
              continue;
            }
            finalLocation = lockFallback;
          }
        }

        // ── HOME WRITE PROTECTION ────────────────────────────────────────────
        // If the selected location is home-category but NOT this character's authoritative
        // home (or Vacation Home when Vacation Mode is ON), that write is invalid.
        // Re-select from non-home locations only.
        if (finalLocation.category === 'home' && finalLocation.id !== getEffectiveHomeId(char)) {
          console.warn(`[autonomousMovement] BLOCKED_INVALID_HOME_WRITE: ${char.name} → ${finalLocation.name} (not their home). Re-selecting.`);
          blockedLog.push(`${char.name}: BLOCKED_INVALID_HOME_WRITE — ${finalLocation.name} is not their authoritative home`);
          const nonHomeLocations = eligibleLocations.filter(loc => loc.category !== 'home' && loc.category !== 'generic');
          const homeFallback = selectBestLocation(nonHomeLocations, char, vals, nowET);
          if (!homeFallback) {
            console.log(`[autonomousMovement] ${char.name}: no non-home fallback, skipping`);
            skippedLog.push(`${char.name}: blocked wrong home write, no non-home fallback`);
            continue;
          }
          finalLocation = homeFallback;
        }

        // ── DIRECT LOCATION WRITE — no transit phase ────────────────────────
        // active_created_characters move immediately to the selected destination.
        // Need fulfillment and dwell duration are handled by simulateActiveCharacterNeeds
        // and the existing activity/dwell systems. The promised-arrival guard above
        // (after Tier 3.5) already skipped protected characters, so this ordinary
        // movement branch only runs for unprotected characters.
        // The destination's own space, chosen from what Places already keeps — a business to
        // eat or drink in, or a public space of the place. A residence is never chosen.
        const finalSpace = bestInternalSpace(finalLocation, char, vals, nowET, scoreLocation);
        const arrived = await writeCharacterToDestination(base44, char, finalLocation.id, finalLocation.name, {
          resolvedPresenceStatus: 'visiting',
          resolvedLocationType: 'visit',
          resolvedSourceReason: `autonomous_needs: ${top.key}(${Math.round(top.value)})`,
          nowET,
          spaceId: finalSpace?.spaceId || null,
          spaceName: finalSpace?.spaceName || null,
        });
        // A rejected or failed commit is not an arrival: no activity, no benefit, no purchase,
        // no successful-move count, and the character keeps their actual circumstances.
        if (!arrived) {
          blockedLog.push(`${char.name}: commit to ${finalSpace?.spaceName || finalLocation.name} was not accepted — no arrival consequences applied`);
          continue;
        }
        // What the person actually arrived at — the establishment inside the place, when there
        // is one — decides both the benefit and the purchase, never the property's own category.
        const arrivalName = finalSpace?.spaceName || finalLocation.name;
        const arrivalCategory = finalSpace?.category || finalLocation.category;
        const internalArrival = finalSpace ? await applyInternalArrival(base44, char, finalLocation, finalSpace, top) : null;
        // ── THE TRIP'S OWN BENEFIT ───────────────────────────────────────────
        // A journey made for Health is the activity: arriving where that care happens pays
        // the established amount now, on the persisted value, instead of waiting for the
        // user to open Scenes, for another activity to be chosen, or for the next hourly
        // pass. Every other need, place and presence is untouched — see the module.
        const healthArrival = finalSpace ? internalArrival?.health : await applyHealthArrivalBenefit(base44, char, finalLocation, top);
        // ── FINANCIAL CONSEQUENCE: fire-and-forget spending trigger ──
        triggerSpendingForDestination(base44, char, finalLocation.id, arrivalName, arrivalCategory, `autonomous_needs: ${top.key}(${Math.round(top.value)})`, top.key, finalSpace ? { internalVenue: true } : {});
        totalMoved++;
        const urgentList = Object.entries(vals)
          .filter(([k, v]) => urgencyLevel(v, k) >= 2)
          .map(([k, v]) => `${k}(${Math.round(v)})`)
          .join(', ') || `${top.key}(${Math.round(top.value)})`;
        const mandatory = isMandatory ? '[MANDATORY]' : '[optional]';
        const healthNote = healthArrival ? ` | ${healthArrival.activity}: health ${healthArrival.health_before} → ${healthArrival.health_after}` : '';
        const msg = `${char.name} → ${finalLocation.name} ${mandatory} needs: ${urgentList}${healthNote}`;
        moveLog.push(msg);
        console.log(`[autonomousMovement] ✓ ${msg}`);
        if (totalMoved >= MAX_MOVES_PER_RUN) {
          console.log(`[autonomousMovement] MAX_MOVES_PER_RUN (${MAX_MOVES_PER_RUN}) reached — stopping run`);
          return Response.json({ success: true, users_processed: Object.keys(byUser).length, characters_moved: totalMoved, moves: moveLog, blocked_with_reason: blockedLog, skipped: skippedLog.length, capped: true, timestamp: new Date().toISOString() });
        }
      }
    }

    return Response.json({
      success: true,
      users_processed: Object.keys(byUser).length,
      characters_moved: totalMoved,
      moves: moveLog,
      blocked_with_reason: blockedLog,
      skipped: skippedLog.length,
      timestamp: new Date().toISOString(),
    });

  } catch (error) {
    console.error('[autonomousMovement]', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});