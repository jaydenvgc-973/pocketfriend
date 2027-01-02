/**
 * OUTFIT ROTATION ENGINE
 *
 * Single source of truth for "what should this character/user be wearing right now?"
 *
 * Priority order:
 *   1. Bath / shower / grooming state
 *   2. Sleepwear (within ~1hr of sleep time or during sleep window)
 *   3. Swimwear (pool, beach, water activity)
 *   4. Gym / workout
 *   5. Work attire (during active work schedule)
 *   6. Formal / event-specific
 *   7. Location-specific (church, school, etc.)
 *   8. Lounge / home relaxing
 *   9. Daily / casual (default)
 *
 * Rotation: within each category, cycles through available outfits
 * rather than always returning the first or previously-active one.
 */

// ── APPROVED OUTFIT CATEGORIES ──────────────────────────────────────────────────
// Only these categories participate in outfit rotation.
// Weather modifiers (cold_weather, hot_weather), Medical, and Travel are NOT categories.
// They are modifiers/overrides and must never receive rotation numbers or advance rotation.
export const OUTFIT_CATEGORIES = [
  // Home
  { value: "lounge",        label: "Lounge / Home",          emoji: "🛋️", group: "Home" },
  { value: "sleepwear",     label: "Sleepwear",              emoji: "😴", group: "Home" },
  { value: "bath",          label: "Bath / Robe",            emoji: "🛁", group: "Home" },
  // Daily Wear
  { value: "daily_casual",  label: "Daily Casual",           emoji: "👕", group: "Daily Wear" },
  { value: "outdoor",       label: "Outdoor / Errands",      emoji: "🌳", group: "Daily Wear" },
  { value: "school",        label: "School",                 emoji: "🎒", group: "Daily Wear" },
  // Gym / Workout
  { value: "gym",           label: "Gym / Workout",          emoji: "🏋️", group: "Gym / Workout" },
  // Swimming
  { value: "swimwear",      label: "Swimwear",               emoji: "🏊", group: "Swimming" },
  // Special Occasion
  { value: "nightlife",     label: "Nightlife / Party",      emoji: "🌃", group: "Special Occasion" },
  { value: "date_night",    label: "Date Night",             emoji: "💘", group: "Special Occasion" },
  { value: "special",       label: "Special / Statement",    emoji: "✨", group: "Special Occasion" },
  // Employment
  { value: "work",          label: "Work",                   emoji: "👔", group: "Employment" },
  // Formal
  { value: "formal",        label: "Formal",                 emoji: "🎩", group: "Formal" },
  { value: "church",        label: "Church / Religious",     emoji: "🛐", group: "Formal" },
  // On Stage Appearance — an outfit LABEL for performing on stage (a gig, a set, a broadcast
  // performance). It is not an eighth rotation group: it belongs to no rotation section and is
  // never chosen by ordinary daily rotation. It is selected for a performance and for a manual
  // Change Clothes selection only.
  { value: "on_stage",      label: "On Stage Appearance",    emoji: "🎤", group: null },
];

// ── ROTATION SECTIONS ──────────────────────────────────────────────────────────
// The seven sections of the rotation interface, in their display order.
// These are rotation sections, not outfit types: every outfit type above stays
// available in the Character Closet and in purchases exactly as before.
export const OUTFIT_ROTATION_SECTIONS = [
  { key: "Home",             emoji: "🏠" },
  { key: "Daily Wear",       emoji: "👕" },
  { key: "Gym / Workout",    emoji: "🏋️" },
  { key: "Swimming",         emoji: "🏊" },
  { key: "Special Occasion", emoji: "✨" },
  { key: "Employment",       emoji: "👔" },
  { key: "Formal",           emoji: "🎩" },
];

/** Category order — used to order outfits that legitimately share a number across types. */
export function categoryOrder(category) {
  const i = OUTFIT_CATEGORIES.findIndex(c => c.value === category);
  return i === -1 ? OUTFIT_CATEGORIES.length : i;
}

// ── ACTIVITY / LOCATION → CATEGORY MAPPING ─────────────────────────────────────
const ACTIVITY_CATEGORY_MAP = [
  // Bath / grooming — highest priority
  { activities: ['bathing', 'showering', 'shower', 'bath', 'hot tub', 'grooming', 'getting ready'], category: 'bath' },
  // Swimming / water
  { activities: ['swimming', 'pool', 'beach', 'water park', 'sunbathing', 'swim', 'snorkeling', 'surfing'], category: 'swimwear' },
  // Gym / workout
  { activities: ['gym', 'workout', 'working out', 'exercise', 'lifting', 'cardio', 'yoga', 'jogging', 'running', 'training', 'rehearsing_dance', 'rehearsing dance', 'dance rehearsal'], category: 'gym' },
  // Sleep
  { activities: ['sleeping', 'asleep', 'napping', 'sleep', 'nap', 'bed time', 'bedtime', 'going to sleep'], category: 'sleepwear' },
  // Church
  { activities: ['church', 'service', 'worship', 'mass', 'prayer', 'praying'], category: 'church' },
  // Formal / event
  { activities: ['wedding', 'funeral', 'gala', 'graduation', 'ceremony', 'black tie', 'formal event'], category: 'formal' },
  // Nightlife
  { activities: ['club', 'nightclub', 'party', 'going out', 'night out', 'bar hopping', 'lounge bar'], category: 'nightlife' },
  // Work
  { activities: ['working', 'at work', 'work shift', 'on the clock', 'office', 'shift'], category: 'work' },
  // School
  { activities: ['school', 'class', 'campus', 'lecture', 'study', 'college', 'university'], category: 'school' },
  // Lounge / home
  { activities: ['relaxing', 'relaxed', 'home', 'chilling', 'hanging at home', 'lounging', 'watching tv', 'cleaning', 'cooking at home'], category: 'lounge' },
  // Date
  { activities: ['date', 'date night', 'romantic dinner', 'anniversary'], category: 'date_night' },
];

// Location category → outfit category mapping
const LOCATION_CATEGORY_TO_OUTFIT = {
  gym: 'gym',
  religion: 'church',
  school: 'school',
  workplace: 'work',
  business: 'work',
  social: 'nightlife',
  home: 'lounge',
  outdoor: 'outdoor',
};

// A temporary accommodation is still a living space. A hotel room, a suite, a guest
// accommodation or a shelter bed supports the same Home clothing an ordinary residence
// does — the Home category describes what the clothing is FOR, and never requires the
// person to be standing at their permanent address.
const LIVING_SPACE_LOCATION_CATEGORIES = new Set(['hotel', 'shelter']);

/**
 * Get a stable rotation index for a pool of outfits.
 * Uses the day-of-year so it changes daily but is deterministic for the same day.
 * Avoids always returning index 0 when multiple options exist.
 */
// ── ET-AUTHORITATIVE DATE HELPERS ────────────────────────────────────────────
// All date comparisons use America/New_York (Eastern Time). UTC is forbidden as
// an application time reference.
function getETNow() {
  return new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
}
function getETTodayStr() {
  const n = getETNow();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
}

function getDailyRotationIndex(outfitPool, characterId = '') {
  if (outfitPool.length <= 1) return 0;
  const etNow = getETNow();
  const dayOfYear = Math.floor((etNow - new Date(etNow.getFullYear(), 0, 0)) / 86400000);
  // Mix in characterId hash so different characters rotate differently
  const idHash = characterId.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);
  return (dayOfYear + idHash) % outfitPool.length;
}

/**
 * Pick an outfit from a category pool, rotating daily.
 * If outfits have rotation_number assigned, they are sorted by that number
 * and cycled in explicit sequence. Outfits without numbers fall back to
 * daily date-based rotation.
 *
 * NOTE: manual_override is NOT checked here. That logic is handled upstream
 * in resolveCurrentOutfit by reading today_category_outfit_overrides /
 * manual_category_selections from the character record — never from closet items.
 */
// rotationEnabled: pass character.outfit_rotation_enabled (defaults true when undefined)
function pickFromPool(pool, currentOutfitId = null, characterId = '', rotationEnabled = true) {
  if (pool.length === 0) return null;
  if (pool.length === 1) return pool[0];

  // ROTATION OFF: always return the selected outfit if it's in this pool
  if (!rotationEnabled && currentOutfitId) {
    const locked = pool.find(o => o.outfit_id === currentOutfitId);
    if (locked) return locked;
  }

  // ROTATION ON: DO NOT prefer current outfit — rotation must always select from the
  // daily algorithm. Preferring currentOutfitId would lock in stale manual selections
  // and cause the "Currently Wearing disagrees with rotation" failure.
  // (Rotation OFF already handled above via the locked-outfit early return.)

  // Sort candidates: numbered outfits first (by rotation_number ascending),
  // then unnumbered. Favorites are prioritized within each tier.
  const numbered = pool
    .filter(o => o.rotation_number != null && o.rotation_number !== "")
    .sort((a, b) => Number(a.rotation_number) - Number(b.rotation_number));
  const unnumbered = pool.filter(o => o.rotation_number == null || o.rotation_number === "");

  // If any outfits have explicit rotation numbers, use them as the ordered sequence
  if (numbered.length > 0) {
    const etNow = getETNow();
    const dayOfYear = Math.floor((etNow - new Date(etNow.getFullYear(), 0, 0)) / 86400000);
    const idHash = characterId.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);
    const idx = (dayOfYear + idHash) % numbered.length;
    return numbered[idx];
  }

  // Fallback: no rotation numbers — use daily rotation among favorites or all
  const favorites = unnumbered.filter(o => o.is_favorite);
  const candidates = favorites.length > 0 ? favorites : unnumbered;
  if (candidates.length === 1) return candidates[0];

  return candidates[getDailyRotationIndex(candidates, characterId)];
}

/**
 * Determine the correct outfit category based on:
 * - presence status (sleep, work, gym, etc.)
 * - activity text (from latest message or current_activity)
 * - location category
 * - time of day
 * - sleep schedule
 */
export function resolveTargetCategory(character, activityText = '', locationCategory = null) {
  const now = new Date();
  const hour = now.getHours();
  const minute = now.getMinutes();

  const presenceStatus = character?.resolved_presence_status || character?.location_status || 'home';
  const currentActivity = (character?.current_activity || '').toLowerCase();
  const combined = `${activityText} ${currentActivity}`.toLowerCase();

  // ── PRIORITY 0: AUTHORITATIVE WORK PRESENCE ─────────────────────────────────
  // The records that place someone at work outrank a stale activity line ("getting
  // ready", "shower", "nap"): a character at work is dressed for work, never in
  // sleepwear or a towel. Uniforms are resolved before this engine runs, so a required
  // uniform still wins over this and over any closet selection.
  // Vacation Mode suspends the SCHEDULE, never the clothing: someone who is actually at
  // work is dressed for work, vacation or not.
  if (presenceStatus === 'at_work' && locationCategory !== 'gym') return 'work';

  // ── PRIORITY 1: BATH STATE ──────────────────────────────────────────────────
  if (ACTIVITY_CATEGORY_MAP[0].activities.some(a => combined.includes(a))) return 'bath';

  // ── PRIORITY 2: SLEEP / PASS-OUT STATE ───────────────────────────────────────
  // passed_out = collapsed from exhaustion — treat same as sleepwear context for outfit purposes
  const isSleeping = presenceStatus === 'sleeping' || presenceStatus === 'napping' || presenceStatus === 'passed_out';
  if (isSleeping) return 'sleepwear';

  // Approaching sleep: within 60 minutes of sleep start
  if (character?.sleep_start_time) {
    const [sleepH, sleepM] = character.sleep_start_time.split(':').map(Number);
    const sleepMinutes = sleepH * 60 + sleepM;
    const nowMinutes = hour * 60 + minute;
    const diff = sleepMinutes > nowMinutes
      ? sleepMinutes - nowMinutes
      : (sleepMinutes + 1440) - nowMinutes; // overnight wrap
    if (diff <= 60 && diff >= 0) return 'sleepwear';
  }
  if (ACTIVITY_CATEGORY_MAP[3].activities.some(a => combined.includes(a))) return 'sleepwear';

  // ── PRIORITY 3: SWIMWEAR ──────────────────────────────────────────────────────
  if (ACTIVITY_CATEGORY_MAP[1].activities.some(a => combined.includes(a))) return 'swimwear';

  // ── PRIORITY 4: WORKOUT / GYM ────────────────────────────────────────────────
  if (presenceStatus === 'at_work' && character?.occupation_location_id) {
    // Will be handled by work logic — but check activity first
    const isGymActivity = ACTIVITY_CATEGORY_MAP[2].activities.some(a => combined.includes(a));
    if (isGymActivity && locationCategory !== 'workplace') return 'gym';
  }
  // Authoritative work presence outranks an activity keyword: a character the records place
  // at work is working, even when the activity line says "running late" — on vacation too.
  if (presenceStatus === 'at_work' && locationCategory !== 'gym') return 'work';
  // "Running late", "running errands", "running to work" and "job training" are not workouts.
  const nonWorkoutText = combined
    .replace(/\brunning (late|behind|errands|out|to|through|around|by|into|short on)\b/g, '')
    .replace(/\b(job|on[- ]the[- ]job|work|career|vocational) training\b/g, '');
  if (ACTIVITY_CATEGORY_MAP[2].activities.some(a => nonWorkoutText.includes(a))) return 'gym';
  if (locationCategory === 'gym') return 'gym';

  // ── PRIORITY 5: WORK ─────────────────────────────────────────────────────────
  // Vacation Mode suspends the SCHEDULE, never the clothing: actual work presence is
  // dressed for work, vacation or not. Only the activity word and the building's category
  // stay suspended while vacationing.
  if (presenceStatus === 'at_work') return 'work';
  if (character?.vacation_mode !== true) {
    if (ACTIVITY_CATEGORY_MAP[10].activities.some(a => combined.includes(a))) return 'work';
    if (locationCategory === 'workplace' || locationCategory === 'business') return 'work';
  }

  // ── PRIORITY 6: FORMAL / EVENT ───────────────────────────────────────────────
  if (ACTIVITY_CATEGORY_MAP[5].activities.some(a => combined.includes(a))) return 'formal';

  // ── PRIORITY 7: LOCATION-SPECIFIC ────────────────────────────────────────────
  // Vacation Mode suppresses workplace/business/school location-category mappings.
  if (locationCategory) {
    const mapped = LOCATION_CATEGORY_TO_OUTFIT[locationCategory];
    // A residential building is not this character's living room. Visiting another
    // person's home does not change anyone into home clothing — only being at home does.
    const isSomeoneElsesHome = locationCategory === 'home' && presenceStatus !== 'home';
    if (mapped && !isSomeoneElsesHome && !(character?.vacation_mode === true && ['work', 'school'].includes(mapped))) {
      return mapped;
    }
    // The room they are staying in is a living space, so Home clothing applies there.
    // Sleeping still resolves to sleepwear above; this is lounging, resting, being in.
    if (LIVING_SPACE_LOCATION_CATEGORIES.has(locationCategory)) return 'lounge';
  }
  if (ACTIVITY_CATEGORY_MAP[4].activities.some(a => combined.includes(a))) return 'church';
  if (ACTIVITY_CATEGORY_MAP[6].activities.some(a => combined.includes(a))) return 'nightlife';
  if (ACTIVITY_CATEGORY_MAP[8].activities.some(a => combined.includes(a))) return 'school';
  if (ACTIVITY_CATEGORY_MAP[10].activities.some(a => combined.includes(a))) return 'date_night';

  // ── PRIORITY 8: LOUNGE / HOME ────────────────────────────────────────────────
  if (presenceStatus === 'home') {
    // Late evening at home → lounge
    if (hour >= 19 || hour < 7) return 'lounge';
    // Daytime at home is less certain — prefer daily_casual but lounge is fine
    return 'lounge';
  }
  if (ACTIVITY_CATEGORY_MAP[9].activities.some(a => combined.includes(a))) return 'lounge';

  // ── PRIORITY 9: DAILY / CASUAL (default) ─────────────────────────────────────
  return 'daily_casual';
}

/**
 * Main function: pick the best current outfit for a character.
 * Returns the outfit object or null if none available.
 *
 * RESOLVER ORDER:
 *   1. Medical override (future hook — not yet a field, reserved)
 *   2. Weather modifier/layer (applied by caller after this returns)
 *   3a. Rotation ON  → check today_category_outfit_overrides for active category
 *   3b. Rotation OFF → check manual_category_selections for active category
 *   4. Normal rotation / fallback chain
 *
 * today_category_outfit_overrides shape:
 *   { date: "YYYY-MM-DD", overrides: { lounge: "outfit_id", daily_casual: "outfit_id", ... } }
 *   Ignored when date is not today. Never written to closet items.
 *
 * manual_category_selections shape:
 *   { lounge: "outfit_id", daily_casual: "outfit_id", ... }
 *   Used only when rotation is OFF. Persistent (no date check).
 *
 * @param {object} character - Full character record
 * @param {string} activityText - Text from latest message or activity context
 * @param {string|null} locationCategory - Location category string (e.g. 'gym', 'home')
 * @returns {object|null} outfit object
 */
export function resolveCurrentOutfit(character, activityText = '', locationCategory = null, forcedCategory = null) {
  if (!character) return null;

  const closet = character.character_closet || [];
  const outfits = closet.filter(item => item.type === 'outfit' || (!item.piece_id?.startsWith('piece_') && item.outfit_id));
  // When closet is empty and rotation is ON, return null — do not fall back to
  // current_outfit as it is stale UI state and not authoritative for rotation.
  const rotationEnabled = character.outfit_rotation_enabled !== false;
  if (outfits.length === 0) return rotationEnabled ? null : (character.current_outfit || null);

  const targetCategory = forcedCategory || resolveTargetCategory(character, activityText, locationCategory);
  const fallbackChain = buildFallbackChain(targetCategory);

  // ── ROTATION ON: check today_category_outfit_overrides ──────────────────────
  // Date comparison uses Eastern Time (America/New_York). UTC is forbidden.
  //
  // AUTHORITY RULE: An override is only honoured when the overridden category is the
  // PRIMARY (first) category in the active fallback chain, OR equals the resolved
  // targetCategory exactly. Cross-category overrides (e.g. a 'lounge' override
  // bleeding into a 'daily_casual' context via cascade) are ignored — otherwise a
  // "Wear Today" selection in one slot contaminates a completely different slot.
  if (rotationEnabled) {
    const overrideState = character.today_category_outfit_overrides;
    const todayStr = getETTodayStr(); // ET-authoritative, never UTC
    const todayOverrides = (overrideState && overrideState.date === todayStr && overrideState.overrides)
      ? overrideState.overrides
      : null;

    // The category in use is the FIRST category in the chain that actually owns clothing.
    // A manual "wear today" selection belongs to that one slot and is honoured there —
    // it is never worn in place of another category's own outfits. So a Daily Casual
    // selection survives a gym trip and is worn again on returning to Daily Casual, while
    // a Work or Lounge outfit the person owns is never replaced by it.
    for (const cat of fallbackChain) {
      const pool = outfits.filter(o => o.category === cat);
      if (pool.length === 0) continue;
      const overrideId = todayOverrides?.[cat];
      if (overrideId) {
        const overrideOutfit = pool.find(o => o.outfit_id === overrideId);
        if (overrideOutfit) return overrideOutfit;
      }
      return pickFromPool(pool, null, character.id, true);
    }
    // No outfits in any chain category — return null. Do not pick from unrelated categories.
    return null;
  }

  // ── ROTATION OFF: check manual_category_selections ───────────────────────────
  const manualSelections = character.manual_category_selections;
  if (manualSelections) {
    for (const cat of fallbackChain) {
      const selectedId = manualSelections[cat];
      if (selectedId) {
        const selectedOutfit = outfits.find(o => o.outfit_id === selectedId);
        if (selectedOutfit) return selectedOutfit;
      }
    }
  }

  // Rotation OFF: current_outfit is the authority.
  // null = no outfit selected. Do NOT fall through to auto-pick from closet.
  // Only return an outfit if current_outfit explicitly points to one.
  const currentOutfitId = character.current_outfit?.outfit_id || null;
  if (!currentOutfitId) return null; // null is a valid "nothing selected" state

  for (const cat of fallbackChain) {
    const pool = outfits.filter(o => o.category === cat);
    if (pool.length > 0) {
      const locked = pool.find(o => o.outfit_id === currentOutfitId);
      if (locked) return locked;
    }
  }
  // current_outfit ID set but not found in closet (deleted outfit) — treat as null.
  // NEVER fall back to whole-closet pick here — that would surface wrong-category outfits.
  return null;
}

/**
 * Build a fallback chain for a given target category.
 * If the exact category isn't available, try sensible alternatives.
 */
function buildFallbackChain(targetCategory) {
  // Fallback chains — only reference approved rotation categories.
  // Weather (cold_weather, hot_weather), Travel, and Medical are NOT categories
  // and must never appear here. They are modifier/override systems only.
  const chains = {
    bath:         ['bath', 'sleepwear', 'lounge'],
    sleepwear:    ['sleepwear', 'lounge', 'daily_casual'],
    swimwear:     ['swimwear', 'gym', 'daily_casual'],
    gym:          ['gym', 'outdoor', 'daily_casual'],
    // Employment falls back to Daily Casual only. A nightclub outfit, formal wear,
    // sleepwear, a towel or swimwear is never employment clothing.
    work:         ['work', 'daily_casual'],
    formal:       ['formal', 'daily_casual'],
    church:       ['church', 'formal', 'daily_casual'],
    nightlife:    ['nightlife', 'date_night', 'special', 'daily_casual'],
    date_night:   ['date_night', 'nightlife', 'special', 'daily_casual'],
    school:       ['school', 'daily_casual'],
    lounge:       ['lounge', 'daily_casual', 'sleepwear'],
    outdoor:      ['outdoor', 'daily_casual'],
    special:      ['special', 'nightlife', 'date_night', 'daily_casual'],
    daily_casual: ['daily_casual', 'outdoor', 'lounge'],
    // Legacy values — if an existing outfit has one of these categories saved in DB,
    // fall through to the nearest approved category. Never surface as selection options.
    cold_weather: ['outdoor', 'daily_casual'],
    hot_weather:  ['outdoor', 'daily_casual', 'swimwear'],
    travel:       ['outdoor', 'daily_casual'],
    medical:      ['lounge', 'daily_casual'],
  };
  return chains[targetCategory] || ['daily_casual', 'lounge', 'outdoor'];
}

/**
 * Build the outfit description string for prompt injection.
 * Returns a ready-to-use string like "white tee, black joggers, Air Force 1s"
 */
export function buildOutfitPromptText(outfit) {
  if (!outfit) return null;
  if (outfit.full_description) return outfit.full_description;
  const parts = [outfit.top, outfit.bottom, outfit.shoes, outfit.outerwear, outfit.accessories]
    .filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : null;
}

/**
 * Get the activity-appropriate outfit category label for display or logging.
 */
export function getCategoryLabel(categoryValue) {
  return OUTFIT_CATEGORIES.find(c => c.value === categoryValue)?.label || categoryValue;
}

/**
 * CANONICAL SPEC CATEGORY ALIASES
 *
 * The spec uses 5 canonical names. These map to the existing category values
 * already used throughout the app. Both names resolve to the same data.
 *
 * Spec name        → Internal value
 * daily_wear       → daily_casual
 * work_attire      → work
 * loungewear       → lounge
 * sleepwear        → sleepwear  (same)
 * swimwear         → swimwear   (same)
 */
export const SPEC_CATEGORY_ALIAS = {
  daily_wear:   'daily_casual',
  work_attire:  'work',
  loungewear:   'lounge',
  sleepwear:    'sleepwear',
  swimwear:     'swimwear',
};

/**
 * Normalize a category value — accepts both spec aliases and internal values.
 * Safe for use anywhere category strings are compared.
 */
export function normalizeCategory(cat) {
  if (!cat) return 'daily_casual';
  return SPEC_CATEGORY_ALIAS[cat] || cat;
}

/**
 * applyManualCategoryOverride
 *
 * Sets a manual outfit selection for ONE category without touching the closet,
 * rotation numbers, or any other category.
 *
 * State separation:
 *   - Rotation ON  → writes to `today_category_outfit_overrides` (date-scoped, expires tomorrow)
 *   - Rotation OFF → writes to `manual_category_selections` (persistent until changed)
 *
 * `character_closet` items are NEVER mutated. No `manual_override` flags on outfit objects.
 *
 * Returns a partial Character update object ready to pass directly to Character.update().
 * The caller must persist it: `Character.update(character.id, result)`.
 *
 * Rules:
 *   - Only the target category changes.
 *   - All other categories are preserved from existing state.
 *   - Rotation numbers are NOT renumbered, reordered, or reset.
 *   - The rotation counter (day-of-year index) is NOT advanced or reset.
 *   - Weather modifiers, medical overrides, and transition logic are unaffected.
 *   - Tomorrow's preview ignores today_category_outfit_overrides entirely.
 *   - Tomorrow's preview only changes if the rotation algorithm would naturally pick next.
 *
 * @param {object} character - Full character record
 * @param {string} targetCategory - Category being overridden (e.g. 'lounge', 'daily_casual')
 * @param {string} newOutfitId - outfit_id of the replacement outfit
 * @returns {object} Partial Character update — pass directly to Character.update()
 */
export function applyManualCategoryOverride(character, targetCategory, newOutfitId) {
  const normalizedCategory = normalizeCategory(targetCategory);
  const rotationEnabled = character.outfit_rotation_enabled !== false;

  if (rotationEnabled) {
    // ── ROTATION ON: today-only override, never persists to tomorrow ──────────
    const todayStr = getETTodayStr(); // ET-authoritative — never UTC
    const existing = character.today_category_outfit_overrides || {};
    // If the stored date is not today, start fresh (stale overrides from yesterday are dropped)
    const existingOverrides = (existing.date === todayStr && existing.overrides) ? { ...existing.overrides } : {};
    existingOverrides[normalizedCategory] = newOutfitId;
    return {
      today_category_outfit_overrides: {
        date: todayStr,
        overrides: existingOverrides,
      },
    };
  } else {
    // ── ROTATION OFF: persistent per-category selection ───────────────────────
    const existingSelections = character.manual_category_selections
      ? { ...character.manual_category_selections }
      : {};
    existingSelections[normalizedCategory] = newOutfitId;
    return {
      manual_category_selections: existingSelections,
    };
  }
}

/**
 * resolveOutfitForDate — date-aware outfit resolver
 *
 * Resolves the outfit a character would wear on a SPECIFIC date (today, tomorrow, etc.)
 * using the canonical rotation algorithm with the given date as the rotation anchor.
 *
 * This is the ONLY correct way to get tomorrow's outfit — never fake it with ID manipulation.
 *
 * @param {object} character - Full character record
 * @param {Date} date - The target date (e.g. new Date() for today, tomorrow's date for tomorrow)
 * @param {string} activityText - Activity context (optional)
 * @param {string|null} locationCategory - Location category (optional)
 * @returns {object|null} outfit object for that date, or null
 */
export function resolveOutfitForDate(character, date, activityText = '', locationCategory = null) {
  if (!character) return null;

  const closet = character.character_closet || [];
  const outfits = closet.filter(item => item.type === 'outfit' || (!item.piece_id?.startsWith('piece_') && item.outfit_id));
  const rotationEnabledForDate = character.outfit_rotation_enabled !== false;
  if (outfits.length === 0) return rotationEnabledForDate ? null : (character.current_outfit || null);

  const targetCategory = resolveTargetCategory(character, activityText, locationCategory);
  const fallbackChain = buildFallbackChain(targetCategory);

  // Date-specific rotation index using ET day-of-year (not UTC)
  const etDate = new Date(date.toLocaleString('en-US', { timeZone: 'America/New_York' }));
  const dayOfYear = Math.floor((etDate - new Date(etDate.getFullYear(), 0, 0)) / 86400000);
  const idHash = (character.id || '').split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);

  function pickForDate(pool) {
    if (pool.length === 0) return null;
    if (pool.length === 1) return pool[0];

    const numbered = pool
      .filter(o => o.rotation_number != null && o.rotation_number !== "")
      .sort((a, b) => Number(a.rotation_number) - Number(b.rotation_number));
    const unnumbered = pool.filter(o => o.rotation_number == null || o.rotation_number === "");

    if (numbered.length > 0) {
      const idx = (dayOfYear + idHash) % numbered.length;
      return numbered[idx];
    }

    const favorites = unnumbered.filter(o => o.is_favorite);
    const candidates = favorites.length > 0 ? favorites : unnumbered;
    if (candidates.length === 1) return candidates[0];
    return candidates[(dayOfYear + idHash) % candidates.length];
  }

  for (const cat of fallbackChain) {
    const pool = outfits.filter(o => o.category === cat);
    if (pool.length > 0) return pickForDate(pool);
  }

  // No outfits in any chain category — return null rather than picking from wrong category.
  return null;
}

// ── ROTATION GROUP TODAY SELECTION ───────────────────────────────────────────
// The existing group-level Today selection calculation (previously embedded in
// RotationSchedulePreview.jsx). Exposed here so the Today preview and the
// Rotation-ON automatic active-outfit handoff consume ONE calculation.
// Behavior mirrors the prior getGroupPreview(isToday=true) exactly: same group
// pools, same numbered sort, same ET day/index, same override scan, same
// scheduled / no_numbered / conflict / rotation_off / no_outfits outcomes.
// No new favorites/unnumbered fallback, no new indexing.
export const OUTFIT_GROUP_CATEGORIES = OUTFIT_CATEGORIES.reduce((acc, c) => {
  // A label with no rotation group (On Stage Appearance) belongs to no section and is
  // never part of a group's pool.
  if (!c.group) return acc;
  if (!acc[c.group]) acc[c.group] = [];
  acc[c.group].push(c.value);
  return acc;
}, {});

export function getGroupForCategory(category) {
  const c = OUTFIT_CATEGORIES.find(o => o.value === category);
  return c?.group || null;
}

export function resolveGroupTodaySelection(character, group) {
  if (!character || !group) return null;
  const catValues = OUTFIT_GROUP_CATEGORIES[group];
  if (!catValues) return null;
  const closet = character.character_closet || [];
  const outfits = closet.filter(item => item.type === 'outfit' || (!item.piece_id?.startsWith('piece_') && item.outfit_id));
  const pool = outfits.filter(o => catValues.includes(o.category));
  if (pool.length === 0) return null;
  const rotationEnabled = character.outfit_rotation_enabled !== false;
  if (!rotationEnabled) return { state: 'rotation_off' };
  // Today override scan across the group's categories (ET date-scoped)
  const overrideState = character.today_category_outfit_overrides;
  if (overrideState?.date && overrideState?.overrides && overrideState.date === getETTodayStr()) {
    for (const cat of catValues) {
      const overrideId = overrideState.overrides[cat];
      if (overrideId) {
        const o = pool.find(x => x.outfit_id === overrideId);
        if (o) return { state: 'scheduled', outfit: o, isOverride: true };
      }
    }
  }
  // Numbering is chronological WITHIN each outfit type, so two different types may
  // legitimately both hold #1. Order by type first, then by the type's own number,
  // and only a repeated number inside the SAME type is a real conflict.
  const numbered = pool
    .filter(o => o.rotation_number != null && o.rotation_number !== "")
    .sort((a, b) => (categoryOrder(a.category) - categoryOrder(b.category))
      || (Number(a.rotation_number) - Number(b.rotation_number)));
  if (numbered.length === 0) return { state: 'no_numbered', total: pool.length };
  const seen = new Set();
  let hasDuplicate = false;
  for (const o of numbered) {
    const key = `${o.category}#${Number(o.rotation_number)}`;
    if (seen.has(key)) { hasDuplicate = true; break; }
    seen.add(key);
  }
  if (hasDuplicate) return { state: 'conflict' };
  const etNow = getETNow();
  const dayOfYear = Math.floor((etNow - new Date(etNow.getFullYear(), 0, 0)) / 86400000);
  const hash = (character.id || '').split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);
  const idx = (dayOfYear + hash) % numbered.length;
  return { state: 'scheduled', outfit: numbered[idx] };
}