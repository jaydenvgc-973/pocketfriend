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
import { rideImageRequest } from "@/lib/sceneRide";
import { readAccessPoint } from "@/lib/spaceDesignations";
import { destinationOf, worldOf, DESTINATION_CROSSING_METHODS } from "@/lib/destinationTransport";

export const TRANSPORT_OPTIONS = [
  { id: "bus", label: "Bus", emoji: "🚌", hub: "VGC Central Transit Terminal", stages: ["Bus terminal", "Bus"], vehicleStage: "Bus" },
  { id: "train", label: "Train", emoji: "🚆", hub: "VGC Central Transit Terminal", stages: ["Subway", "Train"], vehicleStage: "Train" },
  { id: "taxi", label: "Taxi", emoji: "🚕", hub: "VGC Central Transit Terminal", stages: ["Taxi pickup area", "Taxi"], vehicleStage: "Taxi" },
  {
    id: "plane",
    label: "Airplane",
    emoji: "✈️",
    hub: "VGC International Airport",
    // A flight is the full airport journey: the information desk and baggage claim are
    // ordinary parts of it, and each one advances through the existing ride bar.
    stages: ["Exterior", "Main Lobby", "Information Desk", "Baggage Claim", "Security Checkpoint", "Boarding Gate", "Airplane"],
    // The one stage that is physically inside the aircraft. Every earlier stage is the
    // airport itself — the transportation method is chosen, but nobody has boarded yet.
    vehicleStage: "Airplane",
  },
];

export function transportOption(id) {
  return TRANSPORT_OPTIONS.find((o) => o.id === id) || null;
}

/** The existing venue types that make a workspace an aviation facility. */
const AIRPORT_VENUE_TYPES = ["airport", "airfield", "air_terminal", "airline_terminal", "private_airfield"];

const isAirportWorkspace = (workplace) => [
  workplace?.business_type,
  ...(Array.isArray(workplace?.business_types) ? workplace.business_types.map((t) => t?.type) : []),
].filter(Boolean).map(normalizeVenueType).some((t) => AIRPORT_VENUE_TYPES.includes(t));

const looksLikeAirport = (location) => /airport|airfield|air terminal/i.test(String(location?.name || ""));

/**
 * IS THIS AN AIRPLANE ARRIVAL POINT?
 *
 * A flight lands at an aviation facility, never inside a hotel, restaurant, residence or
 * other establishment. This answers that question from the place's own established records
 * so the destination list can gray out everything an aircraft cannot arrive at.
 */
export function isAviationFacility(location) {
  if (!location) return false;
  if (looksLikeAirport(location)) return true;
  if ((location.workplaces || []).some(isAirportWorkspace)) return true;
  const types = [
    location.business_type,
    ...(Array.isArray(location.business_types) ? location.business_types.map((t) => t?.type) : []),
    ...(Array.isArray(location.venue_types) ? location.venue_types : []),
    ...(Array.isArray(location.subtype) ? location.subtype : []),
  ].filter(Boolean).map(normalizeVenueType);
  return types.some((t) => AIRPORT_VENUE_TYPES.includes(t));
}

/** Does this place sit inside a World (a Destination) rather than stand on its own? */
export function isInsideWorld(location, locations = []) {
  if (!location?.id) return false;
  return (locations || []).some((l) => l?.id && l.id !== location.id
    && String(l.city || "").trim().toLowerCase() === String(location.city || "").trim().toLowerCase()
    && (l.location_type === "destination" || isAviationFacility(l) || (l.environments || []).length > 0));
}

/**
 * WHERE AN AIRCRAFT ACTUALLY LANDS.
 *
 * The destination chosen for a journey is what the travellers intend to visit. The aircraft
 * does not deliver them into that residence, hotel suite or room: it lands at an aviation
 * facility that already exists — an airport configured as a workspace inside the destination
 * property, or an airport the destination's own city already has. When neither exists the
 * journey is left exactly as it is: no airport is invented, and no location is reconfigured.
 *
 * Ground transport is untouched — a taxi, bus or train arrives at the destination itself.
 */
export function resolveArrivalFacility({ option, destination, locations = [] } = {}) {
  if (!option || option.id !== "plane" || !destination?.id) return null;
  // They are already going to an airport: that IS the arrival facility.
  if (looksLikeAirport(destination)) return null;
  // An airport configured inside the destination property itself.
  const workplace = (destination.workplaces || []).find(isAirportWorkspace);
  if (workplace) {
    return {
      locationId: destination.id,
      name: workplace.name,
      spaceLabel: workplace.name,
      unitId: `workspace:${workplace.workplace_id}`,
      zoneName: (workplace.zone_names || [])[0] || "",
    };
  }
  // An airport the destination's own city already has. Another city's airport is never
  // substituted, because that would land the travellers somewhere they were not going.
  const city = String(destination.city || "").trim().toLowerCase();
  if (!city) return null;
  const facility = (locations || []).find((l) => l?.id
    && l.id !== destination.id
    && looksLikeAirport(l)
    && String(l.city || "").trim().toLowerCase() === city);
  if (!facility) return null;
  return {
    locationId: facility.id,
    name: facility.name,
    spaceLabel: facility.name,
    unitId: "",
    zoneName: readAccessPoint(facility.resident_housing_context, facility.zones) || "",
  };
}

/**
 * The stage that is physically inside the vehicle. The selected transportation method says
 * what kind of journey this is; this stage alone says whether the riders are aboard it.
 */
export function transportVehicleStage(option) {
  if (!option) return null;
  if (option.vehicleStage) return option.vehicleStage;
  const stages = Array.isArray(option.stages) ? option.stages : [];
  return stages[stages.length - 1] || null;
}

/** Is this stage the vehicle itself — the only one where the interior is the environment? */
export function isVehicleStage(option, stageName) {
  const vehicle = transportVehicleStage(option);
  if (!vehicle || !stageName) return false;
  return String(stageName).toLowerCase() === String(vehicle).toLowerCase();
}

/** The stage the riders are in right now, and the one the next control leads to. */
export function currentTransportStage(ride) {
  if (!ride?.transport) return null;
  const stages = Array.isArray(ride.stages) ? ride.stages : (ride.transport.stages || []);
  return stages[ride.stageIndex || 0] || stages[0] || null;
}

export function nextTransportStage(ride) {
  if (!ride?.transport) return null;
  const stages = Array.isArray(ride.stages) ? ride.stages : (ride.transport.stages || []);
  const next = (ride.stageIndex || 0) + 1;
  return stages[next] || null;
}

/**
 * Boarding is entering the vehicle itself. Advancing into an airport lobby, a terminal, an
 * information desk or a boarding gate is ordinary progression — never boarding.
 */
export function isNextStageBoarding(ride) {
  return isVehicleStage(ride?.transport, nextTransportStage(ride));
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

/**
 * What a place's own name says it serves. A name is only a fallback — a provider's configured
 * venue types and business types are read first — but the fallback must still name the right
 * method. A name that says another method makes this a provider of THAT method, so a train
 * station is never a taxi stand and a bus terminal is never a boat operator.
 */
const METHOD_NAME_WORDS = {
  plane: ["airport", "airfield", "air terminal", "airline"],
  bus: ["bus", "coach"],
  train: ["train", "rail", "subway", "metro", "tram"],
  taxi: ["taxi", "cab", "ride share", "rideshare", "ride-share"],
  boat: ["ferry", "boat", "marina", "harbor", "harbour", "pier", "dock", "cruise"],
};

/** A hub named only by what it is — a transit terminal, a station, a depot — serves the ground methods. */
const GENERIC_HUB_NAME = /transit|terminal|station|depot|hub|interchange/;

/** Is this place configured, by its own records, as a provider for this method? */
function isConfiguredHub(l, option) {
  if (!l) return false;
  const wanted = TRANSPORT_VENUE_TYPES[option?.id] || [];
  const types = [
    l.business_type,
    ...(Array.isArray(l.business_types) ? l.business_types.map((t) => t?.type) : []),
    ...(Array.isArray(l.venue_types) ? l.venue_types : []),
    ...(Array.isArray(l.subtype) ? l.subtype : []),
  ].filter(Boolean).map(normalizeVenueType);
  if (types.some((t) => wanted.includes(t))) return true;
  if (internalTransportWorkspace(l, option, null)) return true;
  const cat = String(l?.category || "").toLowerCase();
  if (cat !== "transportation") return false;
  // Its configuration says which methods it serves. When it declares transportation types
  // and none of them is this method, it does not serve this method — its name cannot say
  // otherwise. A place with no transportation configuration at all keeps name recognition.
  const allTransportTypes = new Set(Object.values(TRANSPORT_VENUE_TYPES).flat());
  if (types.some((t) => allTransportTypes.has(t))) return false;
  const name = String(l?.name || "").toLowerCase();
  const names = (id) => (METHOD_NAME_WORDS[id] || []).some((w) => name.includes(w));
  // An aircraft only ever boards at an aviation facility.
  if (option.id === "plane") return names("plane");
  // The name says a different method: it is that method's provider, not this one.
  if (Object.keys(METHOD_NAME_WORDS).some((id) => id !== option.id && names(id))) return false;
  if (names(option.id)) return true;
  return GENERIC_HUB_NAME.test(name);
}

/**
 * Does this journey have to be served from inside the World it starts in?
 *
 * A method that cannot cross a Destination boundary can only lead somewhere inside the same
 * Destination, so its provider must belong to that Destination too. True for a journey begun
 * inside a designated Destination by any method other than a crossing one.
 */
export function isContainedJourney(locations = [], option, context = {}) {
  const here = context.location || null;
  const hereDestination = destinationOf(here, locations);
  return !!hereDestination && !DESTINATION_CROSSING_METHODS.has(option?.id);
}

/**
 * The existing hub location for an option — matched from the records, never created.
 *
 * THE PROVIDER MUST BELONG TO THE JOURNEY'S OWN PLACE. A hub named by the option is a
 * global default, and a journey that begins and ends inside one Destination must not be
 * served by a terminal outside it: that took the travellers out of the Destination for a
 * trip that never leaves it. So the property's own configured stand is checked first, then
 * a provider inside the same place, and the named hub is the fallback for journeys that
 * really are leaving. Nothing is invented when no provider exists, and for a journey that
 * cannot leave its Destination, containment governs every step including that fallback.
 */
export function findTransportHub(locations = [], option, context = {}) {
  if (!option) return null;

  // A stand, terminal or station configured INSIDE the property the scene is standing in is
  // this journey's provider — the workspace itself, with the rooms Places already gave it.
  if (internalTransportWorkspace(context.location, option, context.spaceId)) return context.location;

  const here = context.location || null;
  const hereWorld = worldOf(here, locations);
  const hereDestination = destinationOf(here, locations);

  // A provider that belongs to the World the travellers are already in — by record
  // identity, or by the id link the provider's own record already carries. One World may
  // hold several cities and two Worlds may hold cities of the same name, so a name decides
  // nothing here: the membership is read from the ids.
  if (here && hereWorld) {
    const inWorld = (locations || []).find((l) => l?.id && l.id !== here.id
      && isConfiguredHub(l, option)
      && (l.id === hereWorld.id || worldOf(l, locations)?.id === hereWorld.id));
    if (inWorld) return inWorld;
  }
  if (here) {
    if (hereDestination) {
      const inDestination = (locations || []).find((l) => l?.id && l.id !== here.id
        && isConfiguredHub(l, option)
        && destinationOf(l, locations)?.id === hereDestination.id);
      if (inDestination) return inDestination;
    }
  }

  // CONTAINMENT GOVERNS THE FALLBACK TOO. A journey begun inside a Destination by a method
  // that cannot cross its boundary can only end inside that same World, so no provider
  // outside it may serve it — not by matching name, category, business type or global hub
  // designation. With none inside, the service is unavailable here, and no journey is
  // invented: nothing is created and nobody is moved out of the World.
  if (isContainedJourney(locations, option, { location: here })) return null;

  // The established hub by its configured name.
  const wanted = String(option.hub || "").toLowerCase();
  const byName = (locations || []).find((l) => String(l?.name || "").toLowerCase().includes(wanted));
  if (byName) return byName;

  // A hub renamed by the user is still the transportation hub it was configured as.
  return (locations || []).find((l) => isConfiguredHub(l, option)) || null;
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
export function buildTransportNarrative({ option, riders = [], hubName, boardingZone, destinationName, originName }) {
  const names = (riders || []).map((r) => r?.name).filter(Boolean);
  const soloUser = names.length === 1 && riders[0]?.isUser;
  const who = soloUser ? "You" : (listNames(names) || "They");
  const where = boardingZone || "the platform";
  const ride = option?.label?.toLowerCase() || "ride";
  const destination = destinationName || "their destination";
  // The actual place they are leaving — never a different residence, workplace or airport.
  const from = originName ? ` from ${originName}` : "";
  return soloUser
    ? `${who} set out${from} and reach ${hubName || "the terminal"}, at ${where}, on your way to ${destination} by ${ride}.`
    : `${who} set out${from} and reach ${hubName || "the terminal"}, at ${where}, on the way to ${destination} by ${ride}.`;
}

/** What the characters know about the journey they are in the middle of. */
export function buildTransportContextBlock(ride) {
  if (!ride?.transport) return "";
  const option = ride.transport;
  const zone = currentTransportStage(ride) || "the terminal";
  const aboard = isVehicleStage(option, zone);
  const destination = ride.destination?.name || "their destination";
  const vehicle = String(transportVehicleStage(option) || option.label).toLowerCase();
  return `=== TAKING TRANSPORTATION (ALREADY TRUE) ===
- Everyone in this scene is travelling by ${option.label.toLowerCase()}${ride.originName ? ` from ${ride.originName}` : ""} via ${ride.hubName || "the terminal"}, on the way to ${destination}.
- The journey has stages, and they are currently in ${zone}. ${aboard
    ? `They are aboard the ${vehicle} itself and travelling.`
    : `They are still inside ${ride.hubName || "the terminal"} and have NOT boarded the ${vehicle} yet. Do not describe them as seated on the ${vehicle}, and do not describe the ${vehicle} interior as the place they are standing.`}
- The destination chosen for this journey is ${destination}. The terminal is not the destination, and the ${vehicle} is not the destination.
- Ordinary conversation carries on normally. Nobody announces that they are on a bus, a train, a taxi or a plane.`;
}

/**
 * One picture of the journey, drawn in the zone the riders are actually in. The zone's own
 * reference images are the environment; the riders are the only people in frame.
 */
export function transportStageImageRequest(ride, { action = null } = {}) {
  if (!ride?.transport) return null;
  const option = ride.transport;
  const zone = currentTransportStage(ride);
  if (!zone) return null;
  // The stage's own room pictures, and when that room has none saved, the hub's own
  // property images — still this terminal, still not the vehicle, and never the place the
  // journey started from. An empty list here would leave the picture with no environment
  // at all, so the terminal would be invented instead of shown.
  const refs = (() => {
    const zoneRefs = zoneReferenceUrls(ride.hub, zone);
    if (zoneRefs.length > 0) return zoneRefs;
    const hubImages = Array.isArray(ride.hub?.image_urls) ? ride.hub.image_urls.filter(Boolean) : [];
    return hubImages.slice(0, 4);
  })();
  const names = (ride.riders || []).map((r) => r?.name).filter(Boolean);
  const who = listNames(names) || "The travellers";
  // The selected transportation method says what kind of journey this is. The stage alone
  // says where they physically are: an airport lobby is not the aircraft, and the aircraft
  // interior appears only once they have actually boarded it.
  const aboard = isVehicleStage(option, zone);
  const vehicle = String(transportVehicleStage(option) || option.label).toLowerCase();
  const destination = ride.destination?.name || "their destination";
  const lighting = getEasternLightingDescriptor();
  const place = `${zone} of ${ride.hubName || "the terminal"}`;
  const prompt = aboard
    ? `${who} travelling by ${option.label.toLowerCase()} inside the ${vehicle}, seated naturally as passengers on the way to ${destination}, photorealistic. No other people.`
    : `${who} in the ${zone} at ${ride.hubName || "the terminal"}, on the way to ${destination} by ${option.label.toLowerCase()}, standing or walking through this part of the terminal, natural candid posture, photorealistic. This is the terminal — not the inside of the ${vehicle}. No other people.`;

  // An activity changes what they are doing. It never changes the journey, the vehicle or
  // the stage: a kiss at the boarding gate happens at the boarding gate, and a kiss aboard
  // happens inside the vehicle.
  const actionBlock = (() => {
    if (!action?.label) return "";
    const actorText = listNames((action.actorIds || []).map((id) => (ride.riders || []).find((r) => r.id === id)?.name));
    const recipientText = listNames((action.recipientIds || []).map((id) => (ride.riders || []).find((r) => r.id === id)?.name));
    const done = action.behavior === "immediate";
    const verb = (done ? action.pastVerb : action.verb) || String(action.label).toLowerCase();
    const doing = [actorText || "Someone", verb, recipientText].filter(Boolean).join(" ");
    return `\n\nACTION — THE SUBJECT OF THIS PICTURE (the reason it exists): ${doing}${done ? " — already done; depict it as it stands." : " — happening right now."}
- The action is what the camera is looking at; ${aboard ? `the ${vehicle} interior` : zone} is only where it happens. It does not move anyone out of this place and it does not board or disembark anyone.
- Its physical evidence must be visible in the frame: hands, objects, posture, eyelines and the space between the people must make it unmistakable.
- ⛔ NOBODY LOOKS AT THE CAMERA. Nobody poses for a photograph or turns to face the lens.`;
  })();

  return {
    strictCastOnly: true,
    actionFocusIds: (ride.riders || []).map((r) => r.id).filter(Boolean),
    actionOverridePrompt: `${prompt}${actionBlock}`,
    environmentRefsOverride: refs,
    environmentNote: `ENVIRONMENT (authoritative): the whole picture is inside the ${place}${refs.length > 0 ? ", exactly as the supplied reference images show it — the same layout, fittings and materials" : ""}. ${aboard
      ? `This is the interior of the ${vehicle} itself.`
      : `This is the ${zone} inside the terminal, not the vehicle interior: no cabin, no aircraft or train seats, no vehicle windows.`} Apply ${lighting}.`,
    postPromptLock: ` TRANSPORT CONTINUITY: this is one continuous journey by ${option.label.toLowerCase()} to ${destination}, and they are in ${zone}. The same people travel together, in the clothes and appearance their own references show, and nobody is added or replaced. ${aboard
      ? `They are aboard the ${vehicle}; do not move them back into the terminal and do not show a different kind of vehicle.`
      : `They have not boarded yet; do not show the ${vehicle} interior or a different kind of vehicle.`} The terminal and the vehicle are part of the journey, never the destination.`,
    keepImageOnFailure: true,
    maxRefsPerPerson: 1,
    supersede: true,
  };
}

/**
 * The picture for the current ride, whichever kind it is. A journey by bus, train, taxi or
 * plane is drawn from the stage the riders are actually in; a personal car ride is drawn
 * from the owner's own vehicle. Nothing here switches one kind of ride into another.
 */
export function sceneRideImageRequest(ride, shot = null) {
  if (!ride) return null;
  if (ride.transport) return transportStageImageRequest(ride, { action: shot?.action || null });
  return rideImageRequest(ride, shot);
}