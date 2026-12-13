import { useEffect, useState } from "react";
import RideVehiclePicker from "@/components/scene/RideVehiclePicker";
import MissingBelongingModal from "@/components/scene/MissingBelongingModal";
import NextSceneModal from "@/components/scene/NextSceneModal";
import { loadAccountBelongings, hasCar } from "@/lib/ownerBelongings";
import { findTransportHub } from "@/lib/sceneTransport";

/**
 * SceneRideFlow — Take a Ride, from the button to the ride.
 *
 * Clicking Take a Ride always answers: the vehicle-owner selector opens at once, listing
 * the people actually in this scene. The chosen owner's car is read from their own
 * Property / Belongings record — never assumed, never invented. An owner without a car is
 * told so, and cancelling changes nothing. With a car, the same Next Scene modal opens in
 * ride mode (four seats, "Ride"), and the confirmed ride carries the vehicle into the
 * destination scene.
 *
 * Public and hired transportation is the same journey with a different vehicle: choosing
 * Bus, Train, Taxi or Airplane opens that same destination modal, and the existing
 * transportation hub's own zones supply the environment. No extra modal is introduced.
 */
export default function SceneRideFlow({ open, onClose, currentUser, displayName, userPresent, participants = [], locations = [], location = null, activeUnitId = null, onConfirm }) {
  const [belongings, setBelongings] = useState([]);
  const [missing, setMissing] = useState(null);
  const [ride, setRide] = useState(null);
  const [transport, setTransport] = useState(null);

  // The account's own belongings records, so the picker can show what each owner has.
  useEffect(() => {
    if (!open || !currentUser?.email) return;
    let cancelled = false;
    loadAccountBelongings(currentUser.email)
      .then((rows) => { if (!cancelled) setBelongings(rows || []); })
      .catch(() => { if (!cancelled) setBelongings([]); });
    return () => { cancelled = true; };
  }, [open, currentUser?.email]);

  const close = () => { setRide(null); setTransport(null); setMissing(null); onClose(); };

  const selectOwner = (owner) => {
    const car = belongings.find((r) => r.owner_type === owner.type && r.owner_id === owner.id)?.car || null;
    if (!hasCar(car)) { setMissing({ kind: "car", ownerName: owner.name, isUser: owner.type === "user" }); return; }
    setRide({ ...owner, car });
  };

  // The hub is the one already configured in this account's locations — never created here.
  const selectTransport = (option) => {
    // The hub is this account's own terminal — or the airport / terminal configured inside
    // the very property the scene is standing in.
    const hub = findTransportHub(locations, option, { location, spaceId: activeUnitId });
    setTransport({ ...option, hub, hubName: hub?.name || option.hub });
  };

  return (
    <>
      <RideVehiclePicker
        open={open && !ride && !transport}
        userPresent={userPresent}
        currentUser={currentUser}
        displayName={displayName}
        participants={participants}
        belongings={belongings}
        onSelect={selectOwner}
        onSelectTransport={selectTransport}
        onClose={close}
      />
      <MissingBelongingModal
        open={!!missing}
        kind={missing?.kind}
        ownerName={missing?.ownerName}
        isUser={!!missing?.isUser}
        onClose={close}
      />
      {open && ride && (
        <NextSceneModal
          open
          locations={locations}
          participants={participants}
          userPresent={userPresent}
          rideMode
          requiredTravelerIds={ride.type === "character" ? [ride.id] : []}
          originLocation={location}
          transportMethod="personal_vehicle"
          onClose={close}
          onConfirm={(payload) => {
            const owner = ride;
            setRide(null);
            onClose();
            onConfirm({ ...payload, ride: { ownerId: owner.id, ownerType: owner.type, ownerName: owner.name, car: owner.car } });
          }}
        />
      )}
      {open && transport && (
        <NextSceneModal
          open
          locations={locations}
          participants={participants}
          userPresent={userPresent}
          rideMode
          originLocation={location}
          transportMethod={transport.id}
          currentUser={currentUser}
          onClose={close}
          onConfirm={(payload) => {
            const chosen = transport;
            setTransport(null);
            onClose();
            onConfirm({ ...payload, transport: chosen });
          }}
        />
      )}
    </>
  );
}