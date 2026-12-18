import { useEffect, useState } from "react";
import { resolveAvatar } from "@/lib/avatarRegistry";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { X, MapPin, Search, Check, CornerDownRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { buildNextSceneDestinations, filterNextSceneDestinations, parentOwnZoneNames, parentEntryPointZones } from "@/lib/nextSceneDestinations";
import { DESTINATION_BLOCK_REASON } from "@/lib/destinationTransport";
import { journeyBlockReason, passengerRejection } from "@/lib/transportEligibility";
import { resolveArrivalFacility, transportOption, isAviationFacility } from "@/lib/sceneTransport";

/**
 * NextSceneModal — a scene-transition control, not an in-world action.
 *
 * The user picks an existing location (with its zones or units when it has them) and which
 * of the people already in this scene come along. Only the chosen people are moved, through
 * the app's existing presence pipeline; everyone else stays where they are. Nothing changes
 * until Confirm — Cancel closes this and leaves the scene exactly as it was.
 *
 * Who the user is stays honest: present, they may go with the group or send it ahead;
 * observing, they may send the group or only watch the destination. Watching never moves
 * anyone and never puts the user in the room.
 */
export default function NextSceneModal({
  open,
  locations = [],
  participants = [],
  userPresent = true,
  onClose,
  onConfirm,
  // Take a Ride uses this same modal. A ride is not a plain transition: it confirms with
  // "Ride", seats at most four people, and always carries the vehicle's owner.
  rideMode = false,
  requiredTravelerIds = [],
  // Where this scene is, and how the journey is being made. A Destination boundary is
  // crossed by plane or Next Scene only, so the destinations this journey cannot reach stay
  // listed but cannot be chosen. The plain Next Scene transition carries no method and is
  // never restricted.
  originLocation = null,
  transportMethod = null,
  currentUser = null,
  // The account's own character records, resolved from the authoritative ownership fields.
  // A scene participant list is a projection and cannot prove who owns whom.
  ownedCharacterIds = null,
}) {
  const [query, setQuery] = useState("");
  const [destinationId, setDestinationId] = useState("");
  const [spaceKey, setSpaceKey] = useState("");
  const [zoneName, setZoneName] = useState("");
  const [unitId, setUnitId] = useState("");
  const [travelerIds, setTravelerIds] = useState(
    rideMode ? participants.filter((p) => requiredTravelerIds.includes(p.id)).map((p) => p.id) : participants.map((p) => p.id)
  );
  const [mode, setMode] = useState(userPresent ? "go" : "send");
  // Why a selection was refused — stated plainly, in this modal's own styling.
  const [notice, setNotice] = useState("");

  // A new destination re-evaluates everyone already selected: an earlier selection never
  // survives a destination that person cannot reach.
  useEffect(() => {
    setNotice("");
    setTravelerIds((prev) => prev.filter((id) => {
      const person = participants.find((p) => p.id === id);
      if (!person) return false;
      const dest = locations.find((l) => l.id === destinationId) || null;
      return !passengerRejection(person, { methodId: transportMethod, origin: originLocation, destination: dest, locations, currentUser, ownedCharacterIds });
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destinationId, spaceKey]);

  if (!open) return null;
  // Four seats. The account holder takes one of them when they are going along.
  const seatLimit = rideMode ? (userPresent && mode === "go" ? 3 : 4) : Infinity;

  // A property and the spaces already established inside it — its businesses, and its
  // on-site residence when it has one. Choosing a space resolves to that same property.
  const sections = buildNextSceneDestinations(locations);
  const filtered = filterNextSceneDestinations(sections, query);
  const destination = locations.find((l) => l.id === destinationId) || null;
  // A flight lands at an airport. When the chosen place sits inside a Destination World,
  // the flight resolves to that World's own existing aviation facility — a hotel, residence
  // or restaurant is never presented as where the plane arrives.
  const planeArrival = transportMethod === "plane" && destination
    ? resolveArrivalFacility({ option: transportOption("plane"), destination, locations })
    : null;
  // A flight lands at an airport, so an aircraft never arrives at a hotel, restaurant,
  // residence or any other internal establishment. Those stay listed and are grayed out,
  // exactly as the destination list already grays out a place this journey cannot reach.
  // The World itself and an actual aviation facility remain selectable.
  const planeBlocksParent = (loc) => {
    if (transportMethod !== "plane" || !loc) return false;
    if (isAviationFacility(loc)) return false;
    if (loc.location_type === "destination") return false;
    return (loc.environments || []).length > 0
      || (loc.workplaces || []).length > 0
      || (loc.residential_units || []).length > 0;
  };
  const planeBlocksSpace = (space) => transportMethod === "plane"
    && !/airport|airfield|air terminal/i.test(String(space?.name || ""));
  const destinationChildren = sections.find((s) => s.location.id === destinationId)?.children || [];
  const selectedSpace = destinationChildren.find((c) => c.key === spaceKey) || null;
  // A chosen space narrows the room choices to its own rooms. The property itself offers
  // only ITS OWN rooms — a room that belongs to one of its businesses, living spaces or
  // Communal / Public Spaces is that space's, never the property's.
  const zones = selectedSpace
    ? selectedSpace.zoneNames
    : parentOwnZoneNames(destination, destinationChildren);
  const entryZones = parentEntryPointZones(destination);
  const selectDestination = (loc, space) => {
    setDestinationId(loc.id);
    setSpaceKey(space?.key || "");
    setZoneName(space?.zoneName || "");
    setUnitId(space?.unitId || "");
  };

  // Why this person cannot come along on this journey — ownership on a flight, the
  // destination for anything that cannot reach it.
  const rejectionFor = (person) => passengerRejection(person, {
    methodId: transportMethod,
    origin: originLocation,
    destination,
    locations,
    currentUser,
    ownedCharacterIds,
  });
  const anySelectedRejected = travelerIds.some((id) => !!rejectionFor(participants.find((p) => p.id === id)));

  const modes = userPresent
    ? [
      { id: "go", label: rideMode ? "Ride along" : "Go with them", hint: rideMode ? "You ride with them, in the car." : "You and the people you chose move there." },
      { id: "send", label: rideMode ? "Send them without you" : "Send them ahead", hint: rideMode ? "They ride. You stay in this scene." : "They go. You stay in this scene." },
    ]
    : [
      { id: "send", label: rideMode ? "They ride" : "Send them there", hint: rideMode ? "The car takes them; you keep watching, from here." : "They move; you keep watching, from here." },
      ...(rideMode ? [] : [{ id: "watch", label: "Just watch the destination", hint: "Nobody moves. You watch whoever is there." }]),
    ];

  // The vehicle's owner is always in the car, and a ride never exceeds its four seats.
  const isRequired = (id) => requiredTravelerIds.includes(id);
  const toggle = (id) => {
    if (isRequired(id)) return;
    const person = participants.find((p) => p.id === id);
    if (!travelerIds.includes(id)) {
      const rejected = rejectionFor(person);
      // An ineligible passenger is refused here, before anything moves or is charged.
      if (rejected) { setNotice(rejected); return; }
    }
    setNotice("");
    setTravelerIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= seatLimit) return prev;
      return [...prev, id];
    });
  };
  // Sending needs someone to send; going alone and watching alone are both valid.
  const needsTravelers = mode === "send";
  // A Destination is entered or left by plane or Next Scene. Ground transport cannot cross
  // that boundary, so those destinations stay visible and cannot be chosen — and Confirm
  // refuses them as well, so the restriction is not only a visual state.
  const blockedDestination = (loc) => !!journeyBlockReason(transportMethod, originLocation, loc, locations);
  const anyBlocked = filtered.some(({ location: loc }) => blockedDestination(loc));
  const destinationBlocked = !!destination && blockedDestination(destination);
  const canConfirm = !!destinationId && !destinationBlocked && (!needsTravelers || travelerIds.length > 0) && !anySelectedRejected;

  return createPortal(
    <div className="fixed inset-0 z-[195] flex items-end sm:items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[88vh] overflow-y-auto rounded-2xl bg-card border border-border p-4 space-y-4"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-xs uppercase tracking-wider text-muted-foreground">{rideMode ? "Take a Ride" : "Next Scene"}</p>
            <h3 className="text-sm font-bold text-foreground">{rideMode ? "Where is the car headed?" : "Where does this scene go next?"}</h3>
          </div>
          <button onClick={onClose} className="p-1 hover:bg-secondary rounded-lg transition-colors">
            <X className="w-4 h-4 text-muted-foreground" />
          </button>
        </div>

        <div className="space-y-2">
          <p className="text-[11px] font-semibold text-foreground">Destination</p>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-2.5" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search your locations" className="h-8 pl-8 text-xs rounded-lg" />
          </div>
          <div className="max-h-52 overflow-y-auto rounded-xl border border-border divide-y divide-border">
            {filtered.length === 0 ? (
              <p className="px-3 py-3 text-[11px] text-muted-foreground">No location matches that.</p>
            ) : filtered.map(({ location: loc, children }) => {
              const parentPicked = destinationId === loc.id && !spaceKey;
              const locBlocked = blockedDestination(loc) || planeBlocksParent(loc);
              return (
                <div key={loc.id}>
                  <button
                    onClick={() => { if (locBlocked) return; selectDestination(loc, null); }}
                    disabled={locBlocked}
                    title={locBlocked ? DESTINATION_BLOCK_REASON : undefined}
                    className={`w-full flex items-center gap-2 px-3 py-2 text-left transition-colors ${locBlocked ? "opacity-40 cursor-not-allowed" : parentPicked ? "bg-primary/10" : "hover:bg-secondary"}`}
                  >
                    <MapPin className={`w-3.5 h-3.5 flex-shrink-0 ${parentPicked ? "text-primary" : "text-muted-foreground"}`} />
                    <span className={`flex-1 min-w-0 text-xs truncate ${parentPicked ? "text-primary font-medium" : "text-foreground"}`}>{loc.name}</span>
                    {parentPicked && <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />}
                  </button>
                  {/* The spaces already inside this property, directly beneath it. */}
                  {children.map((space) => {
                    const spacePicked = destinationId === loc.id && spaceKey === space.key;
                    const spaceBlocked = locBlocked || planeBlocksSpace(space);
                    return (
                      <button
                        key={space.key}
                        onClick={() => { if (spaceBlocked) return; selectDestination(loc, space); }}
                        disabled={spaceBlocked}
                        title={spaceBlocked && !locBlocked ? "An airplane arrives at an airport, not inside this place." : undefined}
                        className={`w-full flex items-center gap-2 pl-7 pr-3 py-1.5 text-left transition-colors ${spaceBlocked ? "opacity-40 cursor-not-allowed" : spacePicked ? "bg-primary/10" : "hover:bg-secondary"}`}
                      >
                        <CornerDownRight className={`w-3 h-3 flex-shrink-0 ${spacePicked ? "text-primary" : "text-muted-foreground/70"}`} />
                        <span className={`flex-1 min-w-0 text-xs truncate ${spacePicked ? "text-primary font-medium" : "text-foreground/90"}`}>{space.name}</span>
                        <span className="text-[9px] uppercase tracking-wide text-muted-foreground flex-shrink-0">{space.isEntryPoint ? `${space.kindLabel} · entry` : space.kindLabel}</span>
                        {spacePicked && <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
          {anyBlocked && (
            <p className="text-[10px] text-amber-500 leading-relaxed">{DESTINATION_BLOCK_REASON} Those destinations stay listed but cannot be chosen for this journey.</p>
          )}
          {/* An aircraft lands at an airport. When the chosen place is inside a Destination
              World, the flight resolves to that World's own airport and says so — a hotel,
              a residence or a restaurant is never presented as the plane's destination. */}
          {planeArrival && (
            <p className="text-[10px] text-primary leading-relaxed">
              The flight arrives at {planeArrival.name}. From there, local transportation or the location selector takes you anywhere else you can reach.
            </p>
          )}

          {zones.length > 1 && (
            <div className="space-y-1">
              <p className="text-[11px] font-semibold text-foreground">{selectedSpace ? `${selectedSpace.name} · room` : "Room or zone"}</p>
              <div className="flex flex-wrap gap-1">
                <button onClick={() => setZoneName("")} className={`px-2 py-1 rounded-lg border text-[10px] ${!zoneName ? "bg-primary/15 border-primary/50 text-primary" : "bg-secondary border-border text-foreground"}`}>Anywhere</button>
                {zones.map((z) => (
                  <button key={z} onClick={() => setZoneName(z)} className={`px-2 py-1 rounded-lg border text-[10px] ${zoneName === z ? "bg-primary/15 border-primary/50 text-primary" : "bg-secondary border-border text-foreground"}`}>{z}{!selectedSpace && entryZones.includes(z) ? " · entry" : ""}</button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="space-y-2">
          <p className="text-[11px] font-semibold text-foreground">{rideMode ? "Who is riding" : "Who comes along"}</p>
          <p className="text-[10px] text-muted-foreground">
            {rideMode
              ? `Only people in this scene. ${userPresent && mode === "go" ? "You take one of the four seats, so up to three ride with you." : "Up to four people fit in the car."} The owner drives.`
              : "Only people in this scene. Nobody else moves."}
          </p>
          <div className="rounded-xl border border-border divide-y divide-border max-h-36 overflow-y-auto">
            {participants.length === 0 ? (
              <p className="px-3 py-3 text-[11px] text-muted-foreground">No one else is in this scene.</p>
            ) : participants.map((p) => {
              const picked = travelerIds.includes(p.id);
              const required = isRequired(p.id);
              const full = !picked && travelerIds.length >= seatLimit;
              return (
                <button key={p.id} onClick={() => toggle(p.id)} disabled={required || full} className={`w-full flex items-center gap-2 px-3 py-2 text-left transition-colors ${picked ? "bg-primary/10" : full ? "opacity-40 cursor-not-allowed" : "hover:bg-secondary"}`}>
                  <div className="w-7 h-7 rounded-full bg-secondary overflow-hidden flex-shrink-0">
                    {resolveAvatar(p) ? <img src={resolveAvatar(p)} alt={p.name} className="w-full h-full object-cover" /> : <span className="text-[10px] font-bold text-foreground flex items-center justify-center h-full">{p.name?.[0]}</span>}
                  </div>
                  <span className={`flex-1 min-w-0 text-xs truncate ${picked ? "text-primary font-medium" : "text-foreground"}`}>{p.name}{required ? " · driving" : ""}</span>
                  <span className={`w-4 h-4 rounded-full flex items-center justify-center flex-shrink-0 ${picked ? "bg-primary" : "border border-border"}`}>
                    {picked && <Check className="w-2.5 h-2.5 text-primary-foreground" />}
                  </span>
                </button>
              );
            })}
          </div>
          {rideMode && (
            <p className="text-[10px] text-muted-foreground">{travelerIds.length + (userPresent && mode === "go" ? 1 : 0)} of 4 seats taken</p>
          )}
          {notice && <p className="text-[11px] text-amber-500 leading-relaxed">{notice}</p>}
        </div>

        <div className="space-y-1">
          <p className="text-[11px] font-semibold text-foreground">{userPresent ? "You" : "You are watching"}</p>
          {modes.map((m) => (
            <button key={m.id} onClick={() => setMode(m.id)} className={`w-full text-left px-3 py-2 rounded-xl border transition-colors ${mode === m.id ? "bg-primary/10 border-primary/50" : "bg-secondary border-border"}`}>
              <p className={`text-xs font-medium ${mode === m.id ? "text-primary" : "text-foreground"}`}>{m.label}</p>
              <p className="text-[10px] text-muted-foreground">{m.hint}</p>
            </button>
          ))}
        </div>

        <div className="flex gap-2 pt-1">
          <Button variant="ghost" onClick={onClose} className="flex-1 rounded-xl">Cancel</Button>
          <Button
            disabled={!canConfirm}
            onClick={() => onConfirm({
              destination: planeArrival ? { id: planeArrival.locationId, name: planeArrival.name } : destination,
              zoneName: planeArrival ? planeArrival.zoneName : zoneName,
              unitId: planeArrival ? planeArrival.unitId : unitId,
              environmentId: planeArrival ? "" : (selectedSpace?.environmentId || ""),
              spaceLabel: planeArrival ? planeArrival.spaceLabel : (selectedSpace?.name || null),
              // Only people who are actually eligible for THIS journey are handed over.
              travelerIds: travelerIds.filter((id) => !rejectionFor(participants.find((p) => p.id === id))),
              mode,
            })}
            className="flex-1 rounded-xl"
          >
            {rideMode ? "Ride" : "Confirm"}
          </Button>
        </div>
        <p className="text-[10px] text-muted-foreground leading-relaxed">
          {rideMode
            ? "The car stays on screen as its own scene. Nothing changes until you confirm, and cancelling leaves everyone where they are."
            : "Nothing changes until you confirm. Cancelling leaves everyone exactly where they are."}
        </p>
      </motion.div>
    </div>,
    document.body
  );
}