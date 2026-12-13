/**
 * transportEligibility — who may be taken on a journey, and which journeys may happen.
 *
 * Two established distinctions are kept apart:
 *
 *   AIRPLANE — the flight is the account holder's journey, so only characters belonging to
 *   their own account may accompany them.
 *
 *   LOCAL TRANSPORTATION — a taxi, bus, train or car inside the same World may carry a
 *   character from another account when that character is present and can reach the
 *   destination. Ownership is never the reason to refuse a legitimate local ride.
 *
 * World membership is read from the records themselves (`venue_types` carries the World
 * designation), never from names, descriptions, categories or geography.
 */
import { isWorldLocation } from "@/lib/worlds";
import { isMethodBlockedAtDestination, DESTINATION_BLOCK_REASON } from "@/lib/destinationTransport";
import { isOwnedByAccount } from "@/lib/accountOwnership";

/** Methods that stay on the ground: they never cross a World boundary. */
const GROUND_METHODS = new Set(["taxi", "bus", "train", "personal_vehicle"]);
/** The flight — the account holder's own journey. */
const AIR_METHODS = new Set(["plane"]);

export const WORLD_BOUNDARY_REASON =
  "Taxi, bus, train and car travel cannot cross between Worlds or between a World and an outside location.";

/**
 * True when this ground journey would cross a World boundary:
 * World → another World, World → outside location, outside location → World.
 * Inside one World, and between two outside locations, it is permitted.
 */
export function crossesWorldBoundary(methodId, origin, destination) {
  if (!GROUND_METHODS.has(String(methodId || ""))) return false;
  if (!origin || !destination) return false;
  const fromWorld = isWorldLocation(origin);
  const toWorld = isWorldLocation(destination);
  if (fromWorld && toWorld) return String(origin.id) !== String(destination.id);
  return fromWorld !== toWorld;
}

/**
 * Why this journey cannot happen at all, or null when it can. The destination boundary
 * rule is the existing one; the World boundary rule sits beside it.
 */
export function journeyBlockReason(methodId, origin, destination, locations = []) {
  if (!destination) return null;
  if (isMethodBlockedAtDestination(methodId, origin, destination, locations)) return DESTINATION_BLOCK_REASON;
  if (crossesWorldBoundary(methodId, origin, destination)) return WORLD_BOUNDARY_REASON;
  return null;
}

/**
 * Why this person cannot accompany the user on this journey, or null when they can.
 * The message states the actual reason — ownership for a flight, the destination for
 * anything that cannot reach it.
 */
export function passengerRejection(person, { methodId, origin, destination, locations = [], currentUser } = {}) {
  if (!person || person.isUser) return null;
  if (AIR_METHODS.has(String(methodId || "")) && !isOwnedByAccount(person, currentUser)) {
    return "This character belongs to another account and cannot accompany you on this flight.";
  }
  if (journeyBlockReason(methodId, origin, destination, locations)) {
    return "This character cannot accompany you because the selected destination is not accessible to them.";
  }
  return null;
}