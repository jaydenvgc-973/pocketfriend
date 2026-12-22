/**
 * householdContext — the household and financial facts the movement loop scores with.
 *
 * Moved out of the movement entry so the loop keeps one definition of each; behaviour is
 * unchanged. Both values are attached to the character for scoreLocation(): the household
 * food level drives the grocery gate, the balance drives affordability-aware scoring.
 */
import { getEffectiveHomeId } from './movementGuards.ts';

export async function preloadHouseholdAndFinancial(base44, char, userLocations) {
  const homeId = getEffectiveHomeId(char);

  if (homeId) {
    try {
      const hrArr = await base44.asServiceRole.entities.HouseholdResource.filter(
        { owner_email: char.owner_email, home_location_id: homeId, resource_type: 'food' }, null, 1
      ).catch(() => []);
      const hr = hrArr[0];
      const hasHR = !!hr;
      const homeFoodValue = hr ? (hr.home_food_value || 0) : null; // null = no HR record

      // Resolve resident count from home location
      const homeLoc = userLocations.find(l => l.id === homeId);
      const residentCount = homeLoc ? ((homeLoc.residents || []).length || 1) : 1;
      const inventoryLevel = (() => {
        if (homeFoodValue === null) return 'none'; // no household food system — not eligible for grocery
        if (homeFoodValue <= 0) return 'empty';
        const dailyConsumption = residentCount * 3;
        const days = homeFoodValue / dailyConsumption;
        if (days < 3) return 'critical';
        if (days < 7) return 'low';
        if (days < 14) return 'healthy';
        return 'full';
      })();

      char._householdInventory = {
        homeFoodValue,
        residentCount,
        inventoryLevel,
        dailyConsumption: residentCount * 3,
      };
    } catch { char._householdInventory = null; }
  }

  try {
    const finArr = await base44.asServiceRole.entities.CharacterFinancial.filter(
      { character_id: char.id }, null, 1
    ).catch(() => []);
    char._financialBalance = finArr[0] ? (finArr[0].current_balance || 0) : null;
  } catch { char._financialBalance = null; }
}