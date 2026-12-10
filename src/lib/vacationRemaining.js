/**
 * vacationRemaining.js — how much of an established vacation is left.
 *
 * It reads the vacation the app has ALREADY established and stores: the character's own
 * stay in the room they checked in to (the property's real stay registry) and the
 * established duration that stay carries. Nothing is collected again, no timer is started,
 * no expiration process is created and no second vacation record exists.
 *
 * The authoritative time is Eastern Time, which is how every vacation instant is displayed.
 */
import { readUnitStays, vacationEndFor } from "./hotelStay.js";

const ET = "America/New_York";

/** The instant this character's established vacation ends, or null when none is established. */
export function vacationEndForCharacter(character, location, now = Date.now()) {
  if (!character || character.vacation_mode !== true || !location) return null;
  const context = location.resident_housing_context || {};
  const unitId = character.vacation_home_unit_id || null;
  const units = (location.residential_units || []).filter((u) => u?.unit_id && (!unitId || u.unit_id === unitId));
  for (const unit of units) {
    const stay = readUnitStays(context, unit.unit_id)
      .find((s) => s.id === character.id && new Date(s.check_out_at).getTime() > now);
    if (!stay) continue;
    return {
      endsAt: vacationEndFor(stay.check_out_at),
      locationName: location.name || null,
      spaceName: unit.unit_name || null,
    };
  }
  return null;
}

/**
 * The remaining vacation, worded for the user.
 *   ≥ 24 hours  → days and hours
 *   < 24 hours  → hours and minutes
 * Nothing is returned once the established end has passed or Vacation Mode is off.
 */
export function vacationRemaining(character, location, now = Date.now()) {
  const established = vacationEndForCharacter(character, location, now);
  if (!established) return null;
  const endMs = new Date(established.endsAt).getTime();
  if (!Number.isFinite(endMs) || endMs <= now) return null;

  const totalMinutes = Math.floor((endMs - now) / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;

  let remainingLabel;
  if (days >= 1) {
    remainingLabel = `${days} ${days === 1 ? "day" : "days"}, ${hours} ${hours === 1 ? "hour" : "hours"} remaining`;
  } else if (hours >= 1) {
    remainingLabel = `${hours} ${hours === 1 ? "hour" : "hours"}, ${minutes} ${minutes === 1 ? "minute" : "minutes"} remaining`;
  } else {
    remainingLabel = `${Math.max(1, minutes)} ${minutes === 1 ? "minute" : "minutes"} remaining`;
  }

  const end = new Date(endMs);
  const endLabel = `Ends ${end.toLocaleDateString("en-US", { timeZone: ET, month: "long", day: "numeric" })} at ${end.toLocaleTimeString("en-US", { timeZone: ET, hour: "numeric", minute: "2-digit" })}`;

  return {
    endsAt: established.endsAt,
    endLabel,
    remainingLabel,
    destinationName: established.locationName,
    spaceName: established.spaceName,
  };
}