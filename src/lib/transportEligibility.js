/**
 * transportEligibility — who may be taken on a journey, and which journeys may happen.
 *
 * Two established distinctions are kept apart:
 *
 *   ROUTE — whether the chosen method can make this journey at all. The established rule
 *   is the Destination rule: a Destination is crossed by plane or Next Scene only. A World
 *   is NOT a Destination. Briarwick City and Meridian City are Worlds that are not
 *   Destinations, so ordinary ground transportation enters and leaves them normally. The
 *   World designation alone never restricts a route.
 *
 *   PASSENGER — whether this individual may come. A route being open says nothing about a
 *   particular person: they must actually be where this scene is, and they must be able to
 *   reach the destination. On a flight the journey is the account holder's own, so only
 *   their own characters may accompany them. Ordinary local transportation carries people
 *   from different accounts together.
 *
 * World membership and Destination classification are read from the records themselves,
 * never from names, descriptions, categories or geography.
 */
import { isMethodBlockedAtDestination, DESTINATION_BLOCK_REASON, isDestinationLocation } from "@/lib/destinationTransport";
import { isOwnedByAccount } from "@/lib/accountOwnership";

/** The flight — the account holder's own journey. */
const AIR_METHODS = new Set(["plane"]);

export const NOT_HERE_REASON =
  "This character is not here right now, so they cannot come along on this journey.";

/**
 * Why this journey cannot happen at all, or null when it can.
 *
 * A World is not a Destination: the World designation no longer restricts any method. Only
 * a genuine Destination boundary does, and it is the established rule — plane or Next Scene
 * crosses it, nothing else does.
 */
export function journeyBlockReason(methodId, origin, destination, locations = []) {
  if (!destination) return null;
  if (isMethodBlockedAtDestination(methodId, origin, destination, locations)) return DESTINATION_BLOCK_REASON;
  return null;
}

/**
 * Why this person cannot accompany the user on this journey, or null when they can.
 *
 * Each check answers a different question, and the message states the actual reason:
 *   1. On a flight, does this character belong to the account making the journey?
 *   2. Is this character actually where the journey starts? Being listed in the scene is
 *      not evidence of presence — their own recorded location is.
 *   3. Can this particular person reach the destination?
 */
export function passengerRejection(person, { methodId, origin, destination, locations = [], currentUser, ownedCharacterIds = null } = {}) {
  if (!person || person.isUser) return null;

  if (AIR_METHODS.has(String(methodId || "")) && !isOwnedByAccount(person, currentUser, ownedCharacterIds)) {
    return "This character belongs to another account and cannot accompany you on this flight.";
  }

  // Their own authoritative location. A record that carries no resolved location is not
  // proof that they are elsewhere — absence of data never becomes a refusal.
  const recorded = String(person.resolved_current_location_id || "");
  const originId = String(origin?.id || "");
  if (recorded && originId && recorded !== originId) return NOT_HERE_REASON;

  // A Destination is crossed by plane or Next Scene only. For anyone else the destination
  // must be somewhere their existing access already reaches.
  if (destination && isDestinationLocation(destination) && !AIR_METHODS.has(String(methodId || "")) && String(methodId || "") !== "next_scene") {
    return "This character cannot accompany you because the selected destination is not accessible to them.";
  }

  if (journeyBlockReason(methodId, origin, destination, locations)) {
    return "This character cannot accompany you because the selected destination is not accessible to them.";
  }
  return null;
}