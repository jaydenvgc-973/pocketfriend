import React, { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { BedDouble, Lock, Users } from "lucide-react";
import { hotelRoomsWithAvailability, MAX_HOTEL_OCCUPANTS } from "@/lib/hotelStay";

/**
 * HotelCheckInModal — the existing Check In activity, connected to this hotel's real rooms.
 *
 * It lists only the accommodations that actually exist inside this hotel and are actually
 * assignable right now. Nothing is invented: a room that does not exist is never offered, a
 * locked room is never assignable, and a room already holding three guests shows Occupied.
 *
 * A guest who already holds a stay in this hotel is shown as ALREADY CHECKED IN with their
 * room and cannot be checked in a second time — so a conflicting check-in is impossible from
 * this screen, not merely rejected afterwards.
 *
 * The user is a guest like anyone else — they are selectable without needing Life Needs or
 * a character profile, and they count toward the same three-occupant limit.
 */
export default function HotelCheckInModal({
  location,
  workplace,
  candidates = [],
  onConfirm,
  onClose,
  saving = false,
  error = null,
  currentUser = null,
}) {
  const rooms = useMemo(
    () => hotelRoomsWithAvailability(location, workplace, Date.now(), currentUser?.email || null),
    [location, workplace, currentUser?.email],
  );
  const available = rooms.filter((r) => r.available);
  // Reserving the room's remaining space is the booking account's own choice. It is never
  // inferred from marriage, romance, friendship or ownership.
  const [privateRemainder, setPrivateRemainder] = useState(false);
  const [privacyTouched, setPrivacyTouched] = useState(false);

  // Who is already staying in this hotel, and in which room.
  const staysByPerson = useMemo(() => {
    const map = new Map();
    rooms.forEach(({ unit, guests }) => guests.forEach((g) => map.set(g.id, unit)));
    return map;
  }, [rooms]);

  const [unitId, setUnitId] = useState(() => available[0]?.unit?.unit_id || "");
  const [nights, setNights] = useState(2);
  const [selectedIds, setSelectedIds] = useState(() => new Set());

  const room = rooms.find((r) => r.unit.unit_id === unitId) || null;
  const capacity = room ? room.free : 0;
  const viewerEmail = String(currentUser?.email || "").toLowerCase();
  const roomBookedByViewer = !!room && (!room.bookingAccount || room.bookingAccount === viewerEmail);
  // The room's existing privacy choice, as this account left it. It is shown as it is, so
  // the booking account can turn it on or off — both are the same choice, reversed.
  const privacyOn = !!room?.privacy?.enabled && roomBookedByViewer;
  // Until the user changes it, the room shows the privacy choice that is actually in force.
  const effectivePrivate = privacyTouched ? privateRemainder : privacyOn;
  const showPrivacyControl = !!room && roomBookedByViewer && (room.free > 0 || privacyOn);
  const selectedPeople = candidates.filter((p) => selectedIds.has(p.id));
  const checkableCandidates = candidates.filter((p) => !staysByPerson.has(p.id));

  const togglePerson = (id) => {
    if (staysByPerson.has(id)) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else if (room && next.size < capacity) next.add(id);
      return next;
    });
  };

  const selectRoom = (nextUnitId) => {
    setUnitId(nextUnitId);
    const nextRoom = rooms.find((r) => r.unit.unit_id === nextUnitId);
    setSelectedIds((prev) => new Set([...prev].slice(0, nextRoom ? nextRoom.free : 0)));
    // The room's own current privacy state, not a guess: a reservation already made
    // private shows as private, and can be opened up again from here.
    const viewer = String(currentUser?.email || "").toLowerCase();
    const bookedByViewer = !!nextRoom && (!nextRoom.bookingAccount || nextRoom.bookingAccount === viewer);
    setPrivateRemainder(!!nextRoom?.privacy?.enabled && bookedByViewer);
  };

  const canConfirm = !!room && room.available && selectedPeople.length > 0 && !saving;
  const hotelName = workplace?.name?.trim() || location?.name || "this hotel";

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => !saving && onClose?.()}>
      <div className="w-full sm:max-w-md max-h-[88vh] overflow-y-auto bg-card border border-border rounded-t-2xl sm:rounded-2xl p-4 space-y-3" onClick={(e) => e.stopPropagation()}>
        <div>
          <h3 className="text-sm font-bold text-foreground flex items-center gap-1.5">
            <BedDouble className="w-4 h-4 text-primary" /> Check in
          </h3>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Choose who is checking in and the room they are staying in at {hotelName}.
          </p>
        </div>

        {/* Who is checking in — the user and the characters who are actually here. */}
        <div className="space-y-1">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Guests</p>
          <div className="space-y-1">
            {candidates.length === 0 && (
              <p className="text-xs text-muted-foreground py-2">No one is here to check in.</p>
            )}
            {candidates.map((person) => {
              const stayUnit = staysByPerson.get(person.id) || null;
              const checked = selectedIds.has(person.id);
              const atLimit = !checked && !stayUnit && selectedIds.size >= capacity;
              return (
                <button
                  key={person.id}
                  onClick={() => togglePerson(person.id)}
                  disabled={!!stayUnit || atLimit}
                  className={`w-full flex items-center gap-2 p-2 rounded-xl border text-left transition-colors ${checked ? "border-primary bg-primary/10" : "border-border bg-secondary/50"} ${(atLimit || stayUnit) ? "opacity-60" : ""}`}
                >
                  <span className={`w-4 h-4 rounded border flex items-center justify-center text-[10px] flex-shrink-0 ${checked ? "bg-primary border-primary text-primary-foreground" : "border-border"}`}>
                    {checked ? "✓" : ""}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm text-foreground truncate">
                      {person.name}{person.isUser ? " (you)" : ""}
                    </span>
                    {stayUnit && (
                      <span className="block text-[10px] text-emerald-400 truncate">
                        Already checked in · {stayUnit.unit_name}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
          {candidates.length > 0 && checkableCandidates.length === 0 && (
            <p className="text-[11px] text-muted-foreground">Everyone here is already checked in.</p>
          )}
        </div>

        {/* The hotel's real accommodations. */}
        <div className="space-y-1">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Rooms</p>
          {rooms.length === 0 && (
            <p className="text-xs text-muted-foreground py-2">
              This hotel has no guest rooms yet. Its rooms are added in the hotel's own workspace.
            </p>
          )}
          {rooms.length > 0 && available.length === 0 && (
            <p className="text-xs text-muted-foreground py-2">
              Every room in this hotel is occupied or locked. No accommodation is available right now.
            </p>
          )}
          <div className="max-h-56 overflow-y-auto space-y-1">
            {rooms.map(({ unit, guests, locked, free, privateToOthers }) => {
              const isSelected = unit.unit_id === unitId;
              const image = (unit.zone_images || [])[0]?.url || null;
              return (
                <button
                  key={unit.unit_id}
                  onClick={() => !locked && free > 0 && !privateToOthers && selectRoom(unit.unit_id)}
                  disabled={locked || free === 0 || privateToOthers}
                  className={`w-full flex items-center gap-2 p-2 rounded-xl border text-left transition-colors ${isSelected ? "border-primary bg-primary/10" : "border-border bg-secondary/50"} ${(locked || free === 0) ? "opacity-60" : ""}`}
                >
                  {image ? (
                    <img src={image} alt={unit.unit_name} className="w-10 h-10 rounded-lg object-cover flex-shrink-0" />
                  ) : (
                    <span className="w-10 h-10 rounded-lg bg-secondary flex items-center justify-center flex-shrink-0">
                      <BedDouble className="w-4 h-4 text-muted-foreground" />
                    </span>
                  )}
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm text-foreground truncate">{unit.unit_name}</span>
                    <span className="block text-[10px] text-muted-foreground truncate">
                      {unit.residence_type || "Room"} ·{" "}
                      {locked ? (
                        <span className="inline-flex items-center gap-0.5"><Lock className="w-2.5 h-2.5" /> locked</span>
                      ) : privateToOthers ? (
                        <span className="inline-flex items-center gap-0.5"><Lock className="w-2.5 h-2.5" /> reserved privately</span>
                      ) : free === 0 ? (
                        <span className="text-rose-400">Occupied</span>
                      ) : guests.length === 0 ? (
                        "available"
                      ) : (
                        <span className="inline-flex items-center gap-0.5">
                          <Users className="w-2.5 h-2.5" /> {guests.length} of {MAX_HOTEL_OCCUPANTS} staying
                        </span>
                      )}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Length of stay. */}
        <div className="flex items-center justify-between gap-2">
          <label className="text-[11px] text-muted-foreground">Length of stay</label>
          <select
            value={nights}
            onChange={(e) => setNights(Number(e.target.value))}
            className="h-8 px-2 rounded-lg bg-secondary border border-border text-xs text-foreground outline-none focus:ring-1 focus:ring-primary/50"
          >
            {[1, 2, 3, 4, 5, 6, 7, 10, 14].map((n) => (
              <option key={n} value={n}>{n} {n === 1 ? "night" : "nights"}</option>
            ))}
          </select>
        </div>

        {/* Optional privacy. The room's capacity and its occupants are untouched: this only
            decides whether its unoccupied space may be taken by another account. */}
        {showPrivacyControl && (
          <button
            onClick={() => { setPrivacyTouched(true); setPrivateRemainder(!effectivePrivate); }}
            className={`w-full flex items-start gap-2 p-2 rounded-xl border text-left transition-colors ${effectivePrivate ? "border-primary bg-primary/10" : "border-border bg-secondary/50"}`}
          >
            <span className={`w-4 h-4 mt-0.5 rounded border flex items-center justify-center text-[10px] flex-shrink-0 ${effectivePrivate ? "bg-primary border-primary text-primary-foreground" : "border-border"}`}>
              {effectivePrivate ? "✓" : ""}
            </span>
            <span className="flex-1 min-w-0">
              <span className="block text-xs text-foreground">
                {effectivePrivate ? "Remaining space is private — untick to open it up" : "Keep the remaining space private"}
              </span>
              <span className="block text-[10px] text-muted-foreground">
                No other account can book the rest of this room. Capacity stays the same, unoccupied space is never recorded as a guest, and the choice ends with your reservation.
              </span>
            </span>
          </button>
        )}

        {error && <p className="text-[11px] text-destructive">{error}</p>}

        <div className="flex gap-2">
          <Button variant="outline" className="flex-1" onClick={() => !saving && onClose?.()} disabled={saving}>Cancel</Button>
          <Button
            className="flex-1"
            disabled={!canConfirm}
            onClick={() => onConfirm?.({ unit: room.unit, nights, participants: selectedPeople, privateRemainder: effectivePrivate })}
          >
            {saving ? "Checking in…" : "Confirm check-in"}
          </Button>
        </div>
      </div>
    </div>
  );
}