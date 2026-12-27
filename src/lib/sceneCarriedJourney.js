/**
 * sceneCarriedJourney — the journey a scene was opened into, read from its own address, and
 * the arrival the preserved journey produces.
 *
 * A journey boards at a terminal, and the terminal is a scene of its own. Everything the
 * travellers actually chose must survive that leg: the destination location, the internal
 * space inside it, the room of that space, and the people who set out. They are written
 * into the address of the terminal scene and read back here, so Arrive at Destination
 * completes the journey that was chosen instead of one reconstructed from another scene.
 *
 * Reading is all this module does. Nothing here decides presence or moves anybody.
 */
import { resolveArrivalFacility, transportOption } from "@/lib/sceneTransport";

/** The journey this scene belongs to, or null when it is not part of one. */
export function readCarriedJourney(search = null) {
  const raw = search === null || search === undefined
    ? (typeof window !== "undefined" ? window.location.search : "")
    : search;
  const params = new URLSearchParams(raw || "");
  const option = transportOption(params.get("transport"));
  if (!option) return null;
  const destinationId = params.get("destId");
  return {
    transport: option,
    hubName: params.get("hubName") || null,
    stages: Array.isArray(option.stages) ? option.stages : [],
    stageIndex: Number(params.get("stage") || 0) || 0,
    destination: destinationId ? { id: destinationId, name: params.get("destName") || "" } : null,
    originName: params.get("from") || null,
    // The arrival that was actually selected: the internal business or residence inside the
    // destination, and the room of it. Empty when the whole place was chosen.
    unitId: params.get("destUnit") || "",
    zoneName: params.get("destZone") || "",
    environmentId: params.get("destEnv") || "",
    spaceLabel: params.get("destSpace") || "",
    // The passengers who set out. Arriving delivers them; it never delivers nobody.
    travelerIds: (params.get("riders") || "").split(",").filter(Boolean),
    riders: [],
    userInCar: false,
  };
}

/**
 * What Arrive at Destination completes: the selected location, its internal space, its room
 * and its passengers, exactly as the journey preserved them. An aircraft still lands at the
 * aviation facility the destination already has; ground transport arrives where it was sent.
 */
export function buildArrivalPayload(ride, locations = []) {
  if (!ride?.destination?.id) return null;
  const arrival = ride.transport
    ? resolveArrivalFacility({ option: ride.transport, destination: ride.destination, locations })
    : null;
  return {
    destination: arrival ? { id: arrival.locationId, name: arrival.name } : ride.destination,
    zoneName: arrival ? arrival.zoneName : ride.zoneName,
    unitId: arrival ? arrival.unitId : ride.unitId,
    environmentId: arrival ? "" : ride.environmentId,
    spaceLabel: arrival ? arrival.spaceLabel : ride.spaceLabel,
    travelerIds: ride.travelerIds || [],
    // THE PASSENGERS THE JOURNEY SET OUT WITH. The arrival is told who was confirmed at the
    // start, so it can tell "nobody was travelling" apart from "the passengers could not be
    // resolved any more" — the second is a failed completion, never an empty arrival.
    expectedTravelerIds: ride.travelerIds || [],
    // Only a ride the account holder was actually in takes them to the destination with the
    // others; a ride they watched leaves them exactly where they are.
    mode: ride.userInCar ? "go" : "send",
  };
}