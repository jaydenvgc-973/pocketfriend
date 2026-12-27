import { useEffect, useState } from "react";
import RideVehiclePicker from "@/components/scene/RideVehiclePicker";
import MissingBelongingModal from "@/components/scene/MissingBelongingModal";
import NextSceneModal from "@/components/scene/NextSceneModal";
import { loadAccountBelongings, hasCar } from "@/lib/ownerBelongings";
import { findTransportHub, isContainedJourney } from "@/lib/sceneTransport";
import { base44 } from "@/api/base44Client";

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
 *
 * OWNERSHIP AND PRESENCE ARE RESOLVED FROM THE RECORDS. The scene's passenger list is a
 * projection (id, name, avatar) and proves nothing about who owns a character or where they
 * are. Both are read here from the authoritative character records, so a legitimately owned
 * character is never mistaken for another account's.
 */
export default function SceneRideFlow({ open, onClose, currentUser, displayName, userPresent, participants = [], locations = [], location = null, activeUnitId = null, onConfirm }) {
  const [belongings, setBelongings] = useState([]);
  const [missing, setMissing] = useState(null);
  const [ride, setRide] = useState(null);
  const [transport, setTransport] = useState(null);
  const [authority, setAuthority] = useState({ owned: null, records: {} });

  // The account's own belongings records, so the picker can show what each owner has.
  useEffect(() => {
    if (!open || !currentUser?.email) return;
    let cancelled = false;
    loadAccountBelongings(currentUser.email)
      .then((rows) => { if (!cancelled) setBelongings(rows || []); })
      .catch(() => { if (!cancelled) setBelongings([]); });
    return () => { cancelled = true; };
  }, [open, currentUser?.email]);

  // The authoritative ownership and presence of everyone in this scene, read from the
  // character records themselves. A read that returns nothing is not evidence of anything:
  // the projection is left as it was rather than a person being refused on a guess.
  const participantKey = participants.map((p) => p.id).join(",");
  useEffect(() => {
    if (!open || !currentUser?.email) return;
    let cancelled = false;
    const ids = (participants || []).map((p) => p.id).filter(Boolean);
    const ownPromise = base44.entities.Character
      .filter({ owner_email: currentUser.email }, "-created_date", 300)
      .catch(() => []);
    const rowPromise = ids.length > 0
      ? base44.entities.Character.filter({ id: { $in: ids } }).catch(() => [])
      : Promise.resolve([]);
    Promise.all([ownPromise, rowPromise]).then(([own, rows]) => {
      if (cancelled) return;
      const records = {};
      for (const r of rows || []) {
        records[r.id] = {
          owner_email: r.owner_email || null,
          owner_user_id: r.owner_user_id || null,
          created_by: r.created_by || null,
          resolved_current_location_id: r.resolved_current_location_id || null,
          resolved_presence_status: r.resolved_presence_status || null,
        };
      }
      setAuthority({ owned: new Set((own || []).map((c) => c.id)), records });
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [open, currentUser?.email, participantKey]);

  const enrichedParticipants = participants.map((p) => (authority.records[p.id] ? { ...p, ...authority.records[p.id] } : p));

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
    // A journey that cannot leave the World it starts in is never served from outside it.
    // With no provider configured inside that World the service is unavailable here, and no
    // journey begins — nobody is carried to an external terminal for a trip that never leaves.
    if (!hub && isContainedJourney(locations, option, { location })) {
      setMissing({ kind: "transport", optionName: option.label });
      return;
    }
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
        optionName={missing?.optionName}
        isUser={!!missing?.isUser}
        onClose={close}
      />
      {open && ride && (
        <NextSceneModal
          open
          locations={locations}
          participants={enrichedParticipants}
          userPresent={userPresent}
          rideMode
          requiredTravelerIds={ride.type === "character" ? [ride.id] : []}
          originLocation={location}
          transportMethod="personal_vehicle"
          currentUser={currentUser}
          ownedCharacterIds={authority.owned}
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
          participants={enrichedParticipants}
          userPresent={userPresent}
          rideMode
          originLocation={location}
          transportMethod={transport.id}
          currentUser={currentUser}
          ownedCharacterIds={authority.owned}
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