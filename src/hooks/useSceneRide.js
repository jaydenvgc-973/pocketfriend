import { useEffect, useRef, useState } from "react";
import { buildRideNarrative, rideSeating, rideViewForAction, RIDE_STOPPED_ACTION_IDS, RIDE_SOLO_ACTION_IDS } from "@/lib/sceneRide";
import { buildTransportNarrative, transportStageImageRequest, sceneRideImageRequest, resolveArrivalFacility, transportOption } from "@/lib/sceneTransport";
import { isMethodBlockedAtDestination } from "@/lib/destinationTransport";
import { activityBehaviorFor } from "@/lib/sceneActivityBehavior";

/**
 * The journey a scene was opened into, read from the address the transition wrote. Absent
 * when this scene is not part of a transportation sequence.
 */
function transportFromAddress() {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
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
    riders: [],
    travelerIds: [],
    userInCar: false,
  };
}

/**
 * useSceneRide — Take a Ride as a scene that happens inside the car.
 *
 * Confirming a ride does not move anybody and does not open a new place. It establishes the
 * car as the current scene: the riders are the cast, the owner's own recorded vehicle is the
 * environment, the destination chosen for the ride is kept here, and the ride is recorded in
 * the feed as an event that has already begun.
 *
 * The ride ends in exactly one way — Arrive at Destination — which hands the preserved
 * destination to the established Next Scene transition. Nothing here travels, remembers, or
 * generates anything of its own.
 */
export function useSceneRide({
  drawImage,
  location,
  locations = [],
  initialTransport = null,
  nextSceneParticipants = [],
  currentUser,
  displayName,
  observeMode,
  setMessages,
  handleNextSceneConfirm,
}) {
  // A journey already under way opens with the scene it belongs to: the terminal it is in,
  // the stage it has reached, and the destination it set out for. The scene carries it in
  // its own address, so the arrival scene continues the same journey instead of restarting
  // it or losing the destination the travellers set out for.
  const [ride, setRide] = useState(() => {
    const carried = initialTransport || transportFromAddress();
    if (!carried) return null;
    return {
      ...carried,
      riders: (carried.riders || []).length > 0
        ? carried.riders
        : nextSceneParticipants.map((p) => ({ id: p.id, name: p.name, isUser: false })),
    };
  });

  // The picture for a moment inside the car: only the camera moves, and only the people
  // doing the thing are in frame. Their seats never change with the view.
  const buildRideShot = (currentRide, action, actorIds, recipientIds = []) => {
    if (!currentRide) return null;
    const ids = (actorIds || []).filter(Boolean);
    const recipients = (recipientIds || []).filter(Boolean);
    const actionId = action?.id || null;
    // One person doing something is framed on that person; a moment between two people is
    // framed as that moment. Either way the camera follows what is actually being done.
    const framedActors = RIDE_SOLO_ACTION_IDS.has(actionId) && recipients.length === 0 ? ids.slice(0, 1) : ids;
    const visibleIds = [...framedActors, ...recipients];
    const view = rideViewForAction({ actionId, actorIds: visibleIds, seating: currentRide.seating });
    // A moment that takes the driver's hands off the wheel pulls the car over first.
    const stopped = RIDE_STOPPED_ACTION_IDS.has(actionId);
    // The activity itself travels with the request: it is the subject of the picture.
    const actionDetail = action ? {
      id: action.id,
      label: action.label,
      emoji: action.emoji,
      behavior: activityBehaviorFor(action),
      verb: action.verb,
      pastVerb: action.past_verb,
      actorIds: framedActors,
      recipientIds: recipients,
    } : null;
    return { view, visibleIds, stopped, action: actionDetail };
  };

  // Every ride picture — the first one and every one after it — comes from the same
  // references, the same seating and the same authoritative hour: the owner's vehicle for a
  // car ride, the stage the riders are actually standing in for a bus, train, taxi or plane.
  // A journey carried in from another scene knows its terminal by name only. The scene it
  // opens in IS that terminal, so its own record supplies the rooms and reference pictures
  // the stage is drawn in — never an invented building.
  const withHub = (currentRide) => {
    if (!currentRide?.transport || currentRide.hub || !location?.id) return currentRide;
    const same = String(currentRide.hubName || "").toLowerCase() === String(location.name || "").toLowerCase();
    return same ? { ...currentRide, hub: location } : currentRide;
  };

  const drawRide = (currentRide, shot) => drawImage(sceneRideImageRequest(withHub(currentRide), shot));

  const handleRideConfirm = (payload) => {
    const owner = payload?.ride || null;
    const car = owner?.car || null;
    const destination = payload?.destination || null;
    const transport = payload?.transport || null;

    // A Destination boundary is crossed by plane or Next Scene only. The destination list
    // already refuses it; this makes the refusal real for the confirmed journey too, so an
    // incompatible method can never execute the transition.
    const methodId = transport ? transport.id : "personal_vehicle";
    if (destination?.id && isMethodBlockedAtDestination(methodId, location, destination)) {
      setMessages((prev) => [...prev, { id: `destination_block_${Date.now()}`, sender: "narrative", content: `${destination.name} is a Destination. It is reached by plane or Next Scene only, so this journey cannot go there by ${transport ? transport.label.toLowerCase() : "car"}.`, timestamp: new Date().toISOString() }]);
      return;
    }

    // TRANSPORTATION — the same journey with a different vehicle. The riders, the chosen
    // destination and the existing transition are unchanged; the hub's own zones supply the
    // environment, and the journey advances through those stages before arrival.
    if (transport && destination?.id) {
      const transportTravelers = nextSceneParticipants.filter((p) => (payload.travelerIds || []).includes(p.id));
      const transportUserInCar = payload.mode === "go" && !observeMode && !!currentUser?.id;
      const transportRiders = [...(transportUserInCar ? [{ id: currentUser.id, name: displayName, isUser: true }] : []), ...transportTravelers];
      const nextTransportRide = {
        transport,
        hub: transport.hub || null,
        hubName: transport.hubName || transport.hub?.name || transport.hub || "the terminal",
        stages: Array.isArray(transport.stages) ? transport.stages : [],
        stageIndex: 0,
        destination,
        // The place they are actually leaving — never a different residence, workplace or airport.
        originName: location?.name || null,
        zoneName: payload.zoneName || "", unitId: payload.unitId || "",
        environmentId: payload.environmentId || "", spaceLabel: payload.spaceLabel || "",
        travelerIds: payload.travelerIds || [], riders: transportRiders, userInCar: transportUserInCar,
      };
      // THE JOURNEY BEGINS AT THE TERMINAL THEY ARE ACTUALLY IN.
      // The account's own configured terminal exists: the travellers physically move there
      // through the existing presence call, and the scene opens inside that terminal — its
      // own rooms, its own people, its own restaurants and staff — with the journey carried
      // along. Who's Here, the location selector, the activities and every picture therefore
      // describe the place the travellers are standing in, never the destination they have
      // not reached. Without a configured terminal nothing is invented: the journey stays in
      // this scene exactly as before.
      if (nextTransportRide.hub?.id && nextTransportRide.hub.id !== location?.id) {
        // The stage's own room is opened only when the terminal actually has it; otherwise
        // the terminal opens at its whole-place level rather than a room that does not exist.
        const openingZone = (nextTransportRide.hub.zones || []).some((z) => z.zone_name === nextTransportRide.stages[0])
          ? nextTransportRide.stages[0]
          : "";
        setRide(null);
        return handleNextSceneConfirm({
          destination: { id: nextTransportRide.hub.id, name: nextTransportRide.hubName },
          zoneName: openingZone,
          unitId: "",
          environmentId: "",
          spaceLabel: nextTransportRide.hubName,
          travelerIds: payload.travelerIds || [],
          mode: payload.mode,
          follow: true,
          transportRide: nextTransportRide,
        });
      }
      setRide(nextTransportRide);
      setMessages((prev) => [...prev, {
        id: `transport_start_${Date.now()}`,
        sender: "narrative",
        content: buildTransportNarrative({
          option: transport, riders: transportRiders, hubName: nextTransportRide.hubName,
          boardingZone: nextTransportRide.stages[0], destinationName: payload.spaceLabel || destination.name,
          originName: nextTransportRide.originName,
        }),
        is_canon_event: true,
        timestamp: new Date().toISOString(),
      }]);
      const firstShot = transportStageImageRequest(nextTransportRide);
      if (firstShot) drawImage(firstShot);
      return;
    }

    // Without a recorded vehicle or a destination there is no ride: the established
    // transition handles the choice exactly as it always has.
    if (!owner?.ownerId || !car || !destination?.id) return handleNextSceneConfirm(payload);

    const travelers = nextSceneParticipants.filter((p) => (payload.travelerIds || []).includes(p.id));
    const userInCar = payload.mode === "go" && !observeMode && !!currentUser?.id;
    // The account holder takes a seat only when they chose to ride along.
    const riders = [...(userInCar ? [{ id: currentUser.id, name: displayName, isUser: true }] : []), ...travelers];
    const driverId = owner.ownerType === "character"
      ? (travelers.find((t) => t.id === owner.ownerId)?.id || travelers[0]?.id || null)
      : (userInCar ? currentUser.id : travelers[0]?.id || null);
    const seating = rideSeating({ riders, driverId });
    const narrative = buildRideNarrative({
      riders,
      ownerName: owner.ownerName,
      ownerIsUser: owner.ownerType === "user",
      car,
      destinationName: payload.spaceLabel || destination.name,
      originName: location?.name,
    });
    const rideStarted = { id: `ride_start_${Date.now()}`, sender: "narrative", content: narrative, is_canon_event: true, timestamp: new Date().toISOString() };

    // Confirming a ride always establishes the ride. Whether the account holder is riding
    // along or watching decides only whether they occupy a seat — never whether the car
    // becomes the scene. The destination is kept for Arrive at Destination, so confirming
    // a ride can never skip straight to it.
    const nextRide = {
      ...owner, car, destination,
      zoneName: payload.zoneName || "", unitId: payload.unitId || "",
      environmentId: payload.environmentId || "", spaceLabel: payload.spaceLabel || "",
      travelerIds: payload.travelerIds || [], riders, seating, userInCar,
    };
    setRide(nextRide);
    // The ride has begun: an event that already happened, never something said out loud.
    setMessages((prev) => [...prev, rideStarted]);
    // The top picture is the car itself — the front cabin, the driver and the seat beside them.
    drawRide(nextRide, { view: "front_seats", visibleIds: [seating.driver?.id, seating.frontPassenger?.id].filter(Boolean), stopped: false });
  };

  // Arriving is the ride's only ending: the same transition every scene uses, with the
  // destination already chosen, so nothing is asked for a second time.
  const handleArriveAtDestination = () => {
    if (!ride) return;
    // An aircraft lands at the aviation facility the destination already has. It never
    // delivers the travellers straight into the residence, hotel suite or room they meant
    // to visit, and no airport is invented when none exists. Ground transport is unchanged.
    const arrival = ride.transport
      ? resolveArrivalFacility({ option: ride.transport, destination: ride.destination, locations })
      : null;
    const payload = {
      destination: arrival ? { id: arrival.locationId, name: arrival.name } : ride.destination,
      zoneName: arrival ? arrival.zoneName : ride.zoneName,
      unitId: arrival ? arrival.unitId : ride.unitId,
      environmentId: arrival ? "" : ride.environmentId,
      spaceLabel: arrival ? arrival.spaceLabel : ride.spaceLabel,
      travelerIds: ride.travelerIds,
      // Only a ride the account holder was actually in takes them to the destination with
      // the others; a ride they watched leaves them exactly where they are.
      mode: ride.userInCar ? "go" : "send",
    };
    setRide(null);
    return handleNextSceneConfirm(payload);
  };

  // Waiting or boarding, then travelling, then arriving. Each step shows the zone the riders
  // are actually in, from that zone's own references — no new modal, no new system.
  const advanceTransportStage = () => {
    if (!ride?.transport) return;
    const lastStage = (ride.stages || []).length - 1;
    if ((ride.stageIndex || 0) >= lastStage) return;
    const nextRide = { ...ride, stageIndex: (ride.stageIndex || 0) + 1 };
    setRide(nextRide);
    const shot = transportStageImageRequest(withHub(nextRide));
    if (shot) drawImage(shot);
  };

  /**
   * THE FIRST PICTURE OF THE JOURNEY.
   *
   * A journey carried into this scene (the terminal it opened in) has not drawn its own
   * first stage yet: the scene it was confirmed in is gone, and the scene that opened in
   * its place starts with nothing on screen. This draws that first stage once, through the
   * same request every later stage uses. Board and Continue are untouched, and Refresh stays
   * manual — no polling, no repeat cycles, one draw per journey.
   */
  const initialStageDrawnRef = useRef(false);
  useEffect(() => {
    if (initialStageDrawnRef.current) return;
    if (!ride?.transport) return;
    if ((ride.stageIndex || 0) !== 0) return;
    initialStageDrawnRef.current = true;
    const shot = transportStageImageRequest(withHub(ride));
    if (shot) drawImage(shot);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ride?.transport?.id, ride?.hub?.id, ride?.stageIndex]);

  return { ride, handleRideConfirm, handleArriveAtDestination, buildRideShot, advanceTransportStage };
}