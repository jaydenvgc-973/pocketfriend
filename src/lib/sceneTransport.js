/**
 * sceneTransport.js — public and hired transportation, using the hubs and zones that
 * already exist in Pocketfriend.
 *
 * A journey is the same scene transition a personal-car ride already is: the riders are the
 * cast, the hub's own zone references are the environment, and the destination chosen in the
 * existing modal is kept for Arrive at Destination. Nothing here creates a location, a zone,
 * a scheduler, a fare or a route — every stage names a zone the hub already has.
 */
import { getEasternLightingDescriptor } from "@/lib/sceneImagePromptBuilder";

export const TRANSPORT_OPTIONS = [
  { id: "bus", label: "Bus", emoji: "🚌", hub: "VGC Central Transit Terminal", stages: ["Bus terminal", "Bus"] },
  { id: "train", label: "Train", emoji: "🚆", hub: "VGC Central Transit Terminal", stages: ["Subway", "Train"] },
  { id: "taxi", label: "Taxi", emoji: "🚕", hub: "VGC Central Transit Terminal", stages: ["Taxi pickup area", "Taxi"] },
  {
    id: "plane",
    label: "Airplane",
    emoji: "✈️",
    hub: "VGC International Airport",
    // A flight is the full airport journey: the information desk and baggage claim are
    // ordinary parts of it, and each one advances through the existing ride bar.
    stages: ["Exterior", "Main Lobby", "Information Desk", "Baggage Claim", "Security Checkpoint", "Boarding Gate", "Airplane"],
  },
];

export function transportOption(id) {
  return TRANSPORT_OPTIONS.find((o) => o.id === id) || null;
}

/**
 * The venue types that make a workspace the place this journey boards from. These are the
 * existing transportation venue types a business can already be configured as.
 */
const TRANSPORT_VENUE_TYPES = {
  plane: ["airport", "airfield"],
  bus: ["bus_terminal", "transit_center"],
  train: ["train_station", "subway_metro_station", "light_rail_station", "transit_center"],
  taxi: ["taxi_stand", "ride_share_pickup"],
};

const normalizeVenueType = (t) => String(t || "").toLowerCase().replace(/[\s\-&]+/g, "_");

/** The workspace inside the scene's own property that carries this journey's venue type. */
function internalTransportWorkspace(location, option, spaceId) {
  if (!location) return null;
  const wanted = TRANSPORT_VENUE_TYPES[option?.id] || [];
  if (wanted.length === 0) return null;
  const workplaces = Array.isArray(location.workplaces) ? location.workplaces : [];
  if (workplaces.length === 0) return null;
  const carries = (w) => [
    w?.business_type,
    ...(Array.isArray(w?.business_types) ? w.business_types.map((t) => t?.type) : []),
  ].filter(Boolean).map(normalizeVenueType).some((t) => wanted.includes(t));
  // The space on screen decides when it is a workspace of this property.
  const selected = typeof spaceId === "string" && spaceId.startsWith("workspace:")
    ? workplaces.find((w) => `workspace:${w.workplace_id}` === spaceId)
    : null;
  if (selected) return carries(selected) ? selected : null;
  return workplaces.find(carries) || null;
}

/** The existing hub location for an option — matched by name, never created. */
export function findTransportHub(locations = [], option, context = {}) {
  if (!option) return null;
  const wanted = String(option.hub || "").toLowerCase();
  const byName = (locations || []).find((l) => String(l?.name || "").toLowerCase().includes(wanted));
  if (byName) return byName;
  // An airport, terminal or stand configured INSIDE the property the scene is standing in
  // is this journey's hub — the workspace itself, with the rooms Places already gave it.
  if (internalTransportWorkspace(context.location, option, context.spaceId)) return context.location;
  // A hub renamed by the user is still the transportation hub it was configured as.
  return (locations || []).find((l) => {
    const cat = String(l?.category || "").toLowerCase();
    const name = String(l?.name || "").toLowerCase();
    if (cat !== "transportation") return false;
    if (option.id === "plane") return /airport|airfield|terminal/.test(name) && /air|flight|airport/.test(name);
    return /transit|terminal|station|depot/.test(name);
  }) || null;
}

/** The zone's own reference images — the environment the picture is drawn in. */
export function zoneReferenceUrls(location, zoneName) {
  const zones = Array.isArray(location?.zones) ? location.zones : [];
  const wanted = String(zoneName || "").toLowerCase();
  const zone = zones.find((z) => String(z?.zone_name || "").toLowerCase() === wanted)
    || zones.find((z) => String(z?.zone_name || "").toLowerCase().includes(wanted))
    || null;
  return Array.isArray(zone?.image_urls) ? zone.image_urls.filter(Boolean) : [];
}

const listNames = (names) => {
  const clean = (names || []).filter(Boolean);
  if (clean.length === 0) return "";
  if (clean.length === 1) return clean[0];
  if (clean.length === 2) return `${clean[0]} and ${clean[1]}`;
  return `${clean.slice(0, -1).join(", ")} and ${clean[clean.length - 1]}`;
};

/** The line that establishes the journey, written from the people actually travelling. */
export function buildTransportNarrative({ option, riders = [], hubName, boardingZone, destinationName }) {
  const names = (riders || []).map((r) => r?.name).filter(Boolean);
  const soloUser = names.length === 1 && riders[0]?.isUser;
  const who = soloUser ? "You" : (listNames(names) || "They");
  const where = boardingZone || "the platform";
  const ride = option?.label?.toLowerCase() || "ride";
  const destination = destinationName || "their destination";
  return soloUser
    ? `${who} make your way to ${where} at ${hubName || "the terminal"} and wait for the ${ride}, on your way to ${destination}.`
    : `${who} make their way to ${where} at ${hubName || "the terminal"} and wait for the ${ride}, on their way to ${destination}.`;
}

/** What the characters know about the journey they are in the middle of. */
export function buildTransportContextBlock(ride) {
  if (!ride?.transport) return "";
  const option = ride.transport;
  const zone = ride.stages?.[ride.stageIndex] || option.stages?.[0] || "the terminal";
  return `=== TAKING TRANSPORTATION (ALREADY TRUE) ===
- Everyone in this scene is travelling by ${option.label.toLowerCase()} from ${ride.hubName || "the terminal"}, on the way to ${ride.destination?.name || "their destination"}.
- They are currently in ${zone}. ${ride.stageIndex === 0 ? "They are waiting for or boarding their transportation." : "They are aboard and travelling."}
- The destination chosen for this journey is ${ride.destination?.name || "their destination"}. The terminal is not the destination.
- Ordinary conversation carries on normally. Nobody announces that they are on a bus, a train, a taxi or a plane.`;
}

/**
 * One picture of the journey, drawn in the zone the riders are actually in. The zone's own
 * reference images are the environment; the riders are the only people in frame.
 */
export function transportStageImageRequest(ride) {
  if (!ride?.transport) return null;
  const option = ride.transport;
  const zone = ride.stages?.[ride.stageIndex] || option.stages?.[0] || null;
  const refs = zoneReferenceUrls(ride.hub, zone);
  const names = (ride.riders || []).map((r) => r?.name).filter(Boolean);
  const who = listNames(names) || "The travellers";
  const boarding = (ride.stageIndex || 0) === 0;
  const destination = ride.destination?.name || "their destination";
  const lighting = getEasternLightingDescriptor();
  const prompt = boarding
    ? `${who} waiting in ${zone} at ${ride.hubName || "the terminal"}, on the way to ${destination}, ${option.label.toLowerCase()} travel, natural candid posture, photorealistic. No other people.`
    : `${who} travelling by ${option.label.toLowerCase()} inside ${zone}, seated naturally as passengers on the way to ${destination}, photorealistic. No other people.`;
  return {
    strictCastOnly: true,
    actionFocusIds: (ride.riders || []).map((r) => r.id).filter(Boolean),
    actionOverridePrompt: prompt,
    environmentRefsOverride: refs,
    environmentNote: `ENVIRONMENT (authoritative): the whole picture is inside ${zone} of ${ride.hubName || "the terminal"}, exactly as the supplied reference images show it — the same layout, fittings and materials. ${boarding ? "This is the waiting or boarding area, not the vehicle interior." : `This is the interior of the ${option.label.toLowerCase()} itself.`} Apply ${lighting}.`,
    postPromptLock: ` TRANSPORT CONTINUITY: this is one continuous journey by ${option.label.toLowerCase()} to ${destination}. The same people travel together, in the clothes and appearance their own references show, and nobody is added or replaced. The terminal and the vehicle are part of the journey, never the destination.`,
    keepImageOnFailure: true,
    maxRefsPerPerson: 1,
    supersede: true,
  };
}