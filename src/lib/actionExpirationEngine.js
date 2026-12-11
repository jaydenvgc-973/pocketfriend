/**
 * ACTION EXPIRATION ENGINE
 * 
 * Enforces action duration limits + resolves expired actions with need updates.
 * MUST be called before generating any response or narrative.
 * 
 * Exported:
 *   classifyActionDuration(actionType, character) → { duration_ms, category }
 *   resolveExpiredAction(character, actionType, timestamp) → { expired: bool, needUpdates: obj, nextState: string }
 *   enforceTimeReconciliation(character, lastActionTimestamp) → { resolved: bool, updates: obj, expired: bool }
 */

/**
 * Maps action types to realistic durations in milliseconds.
 * Used to determine when an action is complete.
 */
const ACTION_DURATIONS = {
  // MICRO-ACTIONS: 2–20 minutes
  'making_coffee':      { min: 3, max: 7, ms: 5 * 60 * 1000 },
  'cooking_eggs':       { min: 3, max: 5, ms: 4 * 60 * 1000 },
  'cooking_breakfast':  { min: 10, max: 20, ms: 15 * 60 * 1000 },
  'eating_breakfast':   { min: 10, max: 20, ms: 15 * 60 * 1000 },
  'eating_lunch':       { min: 15, max: 45, ms: 30 * 60 * 1000 },
  'eating_dinner':      { min: 20, max: 60, ms: 40 * 60 * 1000 },
  'eating_snack':       { min: 5, max: 15, ms: 10 * 60 * 1000 },
  'drinking_coffee':    { min: 5, max: 15, ms: 10 * 60 * 1000 },
  'brushing_teeth':     { min: 2, max: 5, ms: 3 * 60 * 1000 },
  'washing_face':       { min: 2, max: 5, ms: 3 * 60 * 1000 },
  'quick_shower':       { min: 10, max: 20, ms: 15 * 60 * 1000 },
  'full_shower':        { min: 15, max: 30, ms: 20 * 60 * 1000 },
  'changing_clothes':   { min: 3, max: 10, ms: 6 * 60 * 1000 },
  'grabbing_item':      { min: 1, max: 5, ms: 3 * 60 * 1000 },

  // MEDIUM-ACTIONS: 30–180 minutes
  'cooking_meal':       { min: 30, max: 90, ms: 60 * 60 * 1000 },
  'full_meal':          { min: 30, max: 60, ms: 45 * 60 * 1000 },
  'workout':            { min: 30, max: 90, ms: 60 * 60 * 1000 },
  'gym_session':        { min: 45, max: 120, ms: 75 * 60 * 1000 },
  'errands':            { min: 30, max: 120, ms: 75 * 60 * 1000 },
  'shopping':           { min: 30, max: 120, ms: 75 * 60 * 1000 },
  'social_visit':       { min: 30, max: 180, ms: 90 * 60 * 1000 },
  'casual_hangout':     { min: 30, max: 120, ms: 75 * 60 * 1000 },
  'dinner_out':         { min: 60, max: 180, ms: 90 * 60 * 1000 },
  'commute':            { min: 15, max: 60, ms: 30 * 60 * 1000 },
  'travel_block':       { min: 30, max: 120, ms: 60 * 60 * 1000 },

  // LONG-ACTIONS: Schedule-based (hours)
  'work_shift':         { ms: null, note: 'Use schedule fields' },
  'school_class':       { ms: null, note: 'Use schedule fields' },
  'sleep':              { ms: null, note: 'Use schedule fields' },
  'resting':            { min: 20, max: 60, ms: 30 * 60 * 1000 },
  'napping':            { min: 30, max: 120, ms: 60 * 60 * 1000 },
};

/**
 * Classifies action duration by type.
 * Returns { duration_ms, category, min, max }
 */
export function classifyActionDuration(actionType, character = null) {
  const action = actionType?.toLowerCase().trim() || 'unknown';
  const entry = ACTION_DURATIONS[action];

  if (!entry) {
    // Unknown action — default to 15 minutes
    console.warn(`[actionExpiration] Unknown action type: "${actionType}" — defaulting to 15 min`);
    return { duration_ms: 15 * 60 * 1000, category: 'unknown', min: 10, max: 20 };
  }

  if (entry.ms === null) {
    // Schedule-based action
    console.log(`[actionExpiration] Action "${action}" is schedule-based — cannot expire by duration alone`);
    return { duration_ms: null, category: 'scheduled', min: null, max: null };
  }

  return {
    duration_ms: entry.ms,
    category: entry.min && entry.min <= 20 ? 'micro' : entry.min <= 180 ? 'medium' : 'long',
    min: entry.min,
    max: entry.max,
  };
}

/**
 * Determines if an action has expired and what needs to update.
 * 
 * Returns: { expired: bool, needUpdates: { field: change }, nextState: string }
 */
export function resolveExpiredAction(character, actionType, timestamp) {
  if (!character || !actionType || !timestamp) {
    return { expired: false, needUpdates: {}, nextState: null };
  }

  const elapsed = Date.now() - new Date(timestamp).getTime();
  const classified = classifyActionDuration(actionType, character);

  // Schedule-based actions do not auto-expire by duration
  if (classified.category === 'scheduled') {
    console.log(`[actionExpiration] Action "${actionType}" is schedule-based — skipping duration check`);
    return { expired: false, needUpdates: {}, nextState: null };
  }

  if (!classified.duration_ms) {
    return { expired: false, needUpdates: {}, nextState: null };
  }

  const isExpired = elapsed > classified.duration_ms;

  if (!isExpired) {
    const remaining = classified.duration_ms - elapsed;
    console.log(`[actionExpiration] Action "${actionType}" not expired — ${Math.round(remaining / 1000)}s remaining`);
    return { expired: false, needUpdates: {}, nextState: null };
  }

  // Action has expired — determine need updates
  const needUpdates = computeActionNeedUpdates(character, actionType);

  console.log(`[actionExpiration] ✓ Action "${actionType}" EXPIRED after ${Math.round(elapsed / 60000)} min | Updates: ${JSON.stringify(needUpdates)}`);

  return {
    expired: true,
    needUpdates,
    nextState: 'completed_action',
  };
}

/**
 * THE ESTABLISHED NEED EFFECT OF A COMPLETED ACTION OR STATEMENT.
 *
 * This is the one place the amounts and the rules live. A completed action — or a narrative
 * that records one as having happened — is evaluated here, so a shower taken in Scenes and a
 * shower described in a narrative move the same bar by the same amount.
 *
 * It returns only the needs this text actually establishes. Text that establishes nothing
 * returns nothing: no unrelated bar is ever given credit.
 */
export function computeActionNeedUpdates(character, actionText) {
  const needUpdates = {};
  if (!character || !actionText) return needUpdates;
  const normalizedAction = String(actionText).toLowerCase();

  // COOKING IS NOT EATING. Preparing food feeds nobody: it is a task that can steady a
  // person (Mental) and make the home feel good (Comfort). It often precedes a meal, and
  // then the eating rule below applies on its own. Buying groceries likewise supplies food
  // without consuming it, so an errand never moves Hunger.
  const _cooking = /\b(cook|cooks|cooked|cooking|bake|bakes|baked|baking|prepares?|prepared|preparing|making (breakfast|lunch|dinner|supper|a meal))\b/.test(normalizedAction);
  if (_cooking) {
    needUpdates.mental_value = Math.min(100, (character.mental_value || 70) + 8);
    needUpdates.comfort_value = Math.min(100, (character.comfort_value || 70) + 6);
  }

  // EATING — a finished act. Word boundaries keep "great" or "restaurant" from reading as
  // an action, and cooking is excluded above because the food was not eaten yet.
  const _eating = !_cooking && /\b(ate|eats|eating|eaten|meal|meals|food|breakfast|lunch|dinner|supper|snack|burger|sandwich|soup|pasta|pizza|salad|fries|dessert|taco|sushi|bite)\b/.test(normalizedAction);
  if (_eating) {
    needUpdates.hunger_value = Math.min(100, (character.hunger_value || 70) + 30);
  }

  // A coffee or an energy drink restores a little Energy. It is a drink, not a meal, so it
  // never carries the meal's Hunger benefit.
  if (/\b(coffee|espresso|latte|cappuccino|energy drink|tea)\b/.test(normalizedAction)) {
    needUpdates.energy_value = Math.min(100, (character.energy_value || 75) + 10);
  }

  // Sleep, naps and rest restore energy. Boundaries stop "restaurant" from reading as rest.
  if (/\b(sleep|sleeps|slept|sleeping|nap|naps|napped|napping|rest|rests|rested|resting|dozed)\b/.test(normalizedAction)) {
    needUpdates.energy_value = Math.min(100, (character.energy_value || 75) + 40);
  }

  // Personal hygiene actions only: taking a shower/bath, washing face/hair/hands,
  // brushing teeth/hair, grooming. Environmental cleaning (cleaning the bathroom,
  // scrubbing the tub, washing dishes/car/clothes, mopping, sweeping, dusting) is
  // NOT personal hygiene and must not trigger hygiene recovery. Word boundaries
  // prevent "bath" from matching "bathroom", and the body-part/verb-form
  // requirement prevents "wash"/"brush" from matching environmental cleaning.
  const _envClean = /\b(clean(ing|s|ed)|scrub(bing|s|ed)|mopping|mopped|sweeping|swept|vacuuming|vacuumed|dusting|dusted|wiping|wipes|wiped|polishing|polished)\b/.test(normalizedAction) && /\b(bathroom|toilet|kitchen|floor|counter|sink|tub|mirror|dishes|car|clothes|windows|laundry|house|home|room|tiles|rug|carpet|stove|oven)\b/.test(normalizedAction);
  const _envWash = /\b(washes|washed|washing|cleans|cleaned|cleaning)\b[^.!?\n]{0,30}\b(dishes|car|clothes|windows|laundry|floors?)\b/.test(normalizedAction);
  // Differentiated hygiene recovery — different actions have different effects.
  // Full shower → 100. Full bath → at least 90 (never lowers). Partial actions add
  // proportionately smaller amounts and may combine toward 100. No action lowers
  // hygiene; nothing exceeds 100.
  const _hygShower = /\b(showered|showering|showers)\b/.test(normalizedAction) ||
    /\b(takes|took|taking)\b[^.!?\n]{0,20}\bshower\b/.test(normalizedAction) ||
    /\b(quick_shower|full_shower|taking_shower)\b/.test(normalizedAction);
  const _hygBath = !_hygShower && (
    /\b(bathed|bathing|bathes)\b/.test(normalizedAction) ||
    /\b(takes|took|taking)\b[^.!?\n]{0,20}\bbath\b/.test(normalizedAction) ||
    /\btaking_bath\b/.test(normalizedAction)
  );
  const _hygWashHair = /\b(washes|washed|washing)\b[^.!?\n]{0,20}\b(her|his|their|its)?\s?hair\b/.test(normalizedAction) || /\bwashing_hair\b/.test(normalizedAction);
  const _hygWashFace = /\b(washes|washed|washing)\b[^.!?\n]{0,20}\b(her|his|their|its)?\s?face\b/.test(normalizedAction) || /\bwashing_face\b/.test(normalizedAction);
  const _hygWashHands = /\b(washes|washed|washing)\b[^.!?\n]{0,20}\b(her|his|their|its)?\s?hands\b/.test(normalizedAction) || /\b(wash up|washed up|freshen up|freshened up)\b/.test(normalizedAction) || /\bwashing_hands\b/.test(normalizedAction);
  const _hygBrushTeeth = /\b(brushes|brushed|brushing)\b[^.!?\n]{0,20}\b(her|his|their)?\s?teeth\b/.test(normalizedAction) || /\bbrushing_teeth\b/.test(normalizedAction);
  const _hygGroomHair = /\b(grooms|groomed|grooming|groom)\b/.test(normalizedAction) || /\b(brushes|brushed|brushing)\b[^.!?\n]{0,20}\b(her|his|their)?\s?hair\b/.test(normalizedAction) || /\bgrooming_hair\b/.test(normalizedAction);
  const _anyHygiene = _hygShower || _hygBath || _hygWashHair || _hygWashFace || _hygWashHands || _hygBrushTeeth || _hygGroomHair;
  if (_anyHygiene && !_envClean && !_envWash) {
    const _hygBase = character.hygiene_value || 75;
    let _result = _hygBase;
    if (_hygShower) { _result = 100; }
    else {
      if (_hygBath) { _result = Math.max(_result, 90); }
      if (_hygWashHair) { _result = Math.min(100, _result + 15); }
      if (_hygWashFace) { _result = Math.min(100, _result + 12); }
      if (_hygWashHands) { _result = Math.min(100, _result + 6); }
      if (_hygBrushTeeth) { _result = Math.min(100, _result + 8); }
      if (_hygGroomHair) { _result = Math.min(100, _result + 6); }
    }
    needUpdates.hygiene_value = Math.max(_hygBase, Math.min(100, Math.round(_result)));
  }

  // Social/hangout improves social
  if (normalizedAction.includes('social') || normalizedAction.includes('hangout') || normalizedAction.includes('visit')) {
    needUpdates.social_value = Math.min(100, (character.social_value || 65) + 25);
  }

  // Workout decreases energy, may improve health
  if (normalizedAction.includes('workout') || normalizedAction.includes('gym') || normalizedAction.includes('exercise')) {
    needUpdates.energy_value = Math.max(0, (character.energy_value || 75) - 20);
    needUpdates.health_value = Math.min(100, (character.health_value || 80) + 10);
  }

  return needUpdates;
}

/**
 * MAIN RECONCILIATION FUNCTION
 * 
 * Called BEFORE any response generation.
 * Ensures character state reflects time passage + completed actions.
 * 
 * Returns: { resolved: bool, updates: obj, expired: bool, elapsedLabel: string }
 */
export function enforceTimeReconciliation(character, lastActionTimestamp) {
  if (!character || !lastActionTimestamp) {
    return { resolved: true, updates: {}, expired: false, elapsedLabel: 'unknown' };
  }

  const elapsed = Date.now() - new Date(lastActionTimestamp).getTime();
  const elapsedMin = Math.round(elapsed / 60000);
  const elapsedHours = Math.round(elapsed / 3600000);

  // Determine if significant time has passed
  const significantGap = elapsed > 5 * 60 * 1000; // > 5 minutes

  if (!significantGap) {
    console.log(`[timeReconciliation] Only ${elapsedMin}m elapsed — no reconciliation needed`);
    return {
      resolved: false,
      updates: {},
      expired: false,
      elapsedLabel: `${elapsedMin}m ago`,
    };
  }

  // Significant time passed — check current action + needs drift
  const currentAction = character.current_activity || null;
  const lastNeedsSnapshot = character.needs_snapshot || {};

  let needsUpdates = {};
  let expired = false;

  // If character has a current_activity and time has passed, it should be completed
  if (currentAction && elapsedMin > 30) {
    // Micro-action (cooking, eating, etc.) should be done by now
    const classified = classifyActionDuration(currentAction);
    if (classified.duration_ms && elapsed > classified.duration_ms) {
      console.log(`[timeReconciliation] Current action "${currentAction}" has EXPIRED (${elapsedMin}m elapsed)`);
      const resolution = resolveExpiredAction(character, currentAction, lastActionTimestamp);
      needsUpdates = resolution.needUpdates;
      expired = true;
    }
  }

  // General drift: if 2+ hours passed, force needs recalculation based on time-of-day
  // (this is handled by the narrative/response generation, not here)

  return {
    resolved: true,
    updates: needsUpdates,
    expired,
    elapsedLabel: elapsedHours > 0 ? `${elapsedHours}h ago` : `${elapsedMin}m ago`,
  };
}