import { useSyncExternalStore } from "react";
import {
  anyPurchasedMeal,
  purchasedMealFor,
  subscribePurchasedMeals,
} from "@/lib/sceneMealAvailability";

const snapshotFor = (characterId) => () => purchasedMealFor(characterId) || null;
const anySnapshot = () => anyPurchasedMeal();

/**
 * usePurchasedMeal — the prepared meal that has been bought and is still available to eat.
 *
 * Subscribes to the meal store so the Scenes strip gains its contextual Eat the moment food
 * is bought, and loses it the moment that food is eaten.
 */
export default function usePurchasedMeal(characterId = null) {
  const meal = useSyncExternalStore(
    subscribePurchasedMeals,
    characterId ? snapshotFor(characterId) : anySnapshot,
    characterId ? snapshotFor(characterId) : anySnapshot,
  );
  return meal;
}