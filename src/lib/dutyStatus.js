import { isCharacterAsleep } from '@/lib/sleepUtils';
import { isCharacterAtWork } from '@/lib/workScheduleUtils';
import { isEmployedAtLocation, workplaceClaimingCharacter } from '@/lib/employmentAuthority';

/**
 * ACTUAL DUTY STATUS — one rule, used by every scene pathway.
 *
 * Being scheduled and actually being on duty are different things, so duty is decided here from
 * the information the application already holds, in the order the existing authorities define:
 *
 *   1. Current employment at this place, through the employment authority. An obsolete, orphaned
 *      or leftover association is never employment, and no workplace association is manufactured.
 *   2. Authoritative state that ends duty: asleep, hospitalized, in custody, confined.
 *   3. Authoritative physical presence: someone whose own resolved location is elsewhere is not
 *      working here, whatever their schedule says.
 *   4. The shift and hours actually recorded — the place's own recorded shift first, then the
 *      person's own schedule. A workplace that claims the person keeps its own operating hours.
 *
 * Nothing is calculated here that the application does not already calculate: this composes the
 * established employment, shift, hours and presence rules. Interactive and observed scenes both
 * call it, so the two can never disagree about who is on duty.
 */
export function isOnDutyAtLocation(character, location, { locationId = null, canonicalLocationId = null } = {}) {
  if (!character?.id || !location) return false;

  // 1. A valid CURRENT employment association with this place.
  if (!isEmployedAtLocation(character, location)) return false;

  // 2. Authoritative state that ends duty.
  if (isCharacterAsleep(character)) return false;
  const presence = character.resolved_presence_status;
  if (presence === 'hospitalized') return false;
  if (['incarcerated', 'confined', 'house_arrest'].includes(presence)) return false;

  // 3. Authoritative physical presence — their own resolved location outranks a schedule.
  const canonical = canonicalLocationId || character.resolved_current_location_id || null;
  if (canonical && locationId && canonical !== locationId) return false;

  // 4. The recorded shift and hours. The shift stays the place's own recorded shift; a workplace
  // that claims this person supplies its own operating hours, so its hours are respected.
  const workplace = workplaceClaimingCharacter(location, character.id);
  const employer = workplace?.operating_hours ? { ...location, operating_hours: workplace.operating_hours } : location;

  if (isCharacterAtWork(character, employer)) return true;

  // Authoritative presence at work HERE is itself the record of being on duty.
  return presence === 'at_work' && !!locationId && canonical === locationId;
}