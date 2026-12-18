/**
 * sceneMealAvailability — a prepared meal that has already been bought and can still be eaten.
 *
 * The Buy modal charges for the food once. What remains afterwards is a meal that is waiting
 * to be eaten, so the Scenes Eat activity can offer it without charging again. It is consumed
 * the moment it is eaten: a meal is never presented as available after it has been eaten.
 *
 * This is session state for the scene, not a second inventory: groceries and other purchases
 * keep following the existing inventory functionality, and the Hunger benefit itself is still
 * written only by the one canonical eating pipeline.
 */
const purchased = new Map();

const key = (characterId) => String(characterId || "scene");

export function markPurchasedMeal({ characterId = null, label = null, locationName = null } = {}) {
  purchased.set(key(characterId), {
    label: label || "the meal",
    location_name: locationName || null,
    purchased_at: Date.now(),
  });
}

export function hasPurchasedMeal(characterId = null) {
  return purchased.has(key(characterId)) || purchased.size > 0;
}

export function purchasedMealFor(characterId = null) {
  return purchased.get(key(characterId)) || [...purchased.values()][0] || null;
}

export function consumePurchasedMeal(characterId = null) {
  if (characterId) {
    purchased.delete(key(characterId));
    return;
  }
  purchased.clear();
}