/**
 * sceneMealAvailability — prepared food that has been bought and can still be eaten.
 *
 * The Buy modal charges for the food once. What remains afterwards is a MEAL that is waiting
 * to be eaten, identified by the purchase event itself. That identity is what lets the
 * contextual Eat activity consume it without charging again, and what lets the canonical
 * hunger writer recognise that this exact meal has already been credited.
 *
 * One meal is one event: buying a burger and eating that burger is one meal; buying and
 * eating two separate burgers is two meals with two identities.
 *
 * This is session state for the scene, never a second inventory. Groceries stay inventory
 * purchases, and the Hunger benefit itself is still written only by recordEatingEvent.
 */
const meals = new Map();
const listeners = new Set();

const notify = () => listeners.forEach((fn) => {
  try { fn(); } catch { /* a listener never breaks the purchase */ }
});

export function subscribePurchasedMeals(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Record a prepared meal that has just been paid for.
 * `mealEventId` is the identity of that purchase — the offer/purchase event itself.
 */
export function markPurchasedMeal({ characterId = null, label = null, locationName = null, mealEventId = null } = {}) {
  const id = mealEventId || `meal_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  meals.set(String(characterId || "scene"), {
    character_id: characterId || null,
    label: label || "the meal",
    location_name: locationName || null,
    meal_event_id: id,
    purchased_at: Date.now(),
  });
  notify();
}

export function purchasedMealFor(characterId = null) {
  return meals.get(String(characterId || "scene")) || null;
}

export function anyPurchasedMeal() {
  return [...meals.values()][0] || null;
}

export function hasPurchasedMeal(characterId = null) {
  return characterId ? meals.has(String(characterId)) : meals.size > 0;
}

export function consumePurchasedMeal(characterId = null) {
  const key = String(characterId || "scene");
  const removed = meals.delete(key);
  if (removed) notify();
}

/** Consume whichever waiting meal carries this exact purchase identity. */
export function consumeMealByEventId(mealEventId) {
  if (!mealEventId) return;
  let removed = false;
  for (const [key, meal] of meals.entries()) {
    if (meal.meal_event_id === mealEventId) {
      meals.delete(key);
      removed = true;
    }
  }
  if (removed) notify();
}