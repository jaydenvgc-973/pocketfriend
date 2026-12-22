import React, { useMemo } from "react";
import { Home, Lock } from "lucide-react";
import { canEditLocation, locationOwnerEmail } from "@/lib/locationEditingAuthority";

/**
 * DesignSpacePicker — which actual property, and which of its actual rooms.
 *
 * The rooms offered are the spaces Places already holds: a residence's own rooms, a business
 * inside a property, a communal space, or a room of the property itself. Nothing is invented
 * and no duplicate room is created for decorating.
 *
 * A shared residence a character lives in belongs to whoever owns that place, so living
 * there is not an invitation to redecorate it.
 */

function roomsOf(location) {
  const claimedZones = new Set();
  const rooms = [];

  (location.residential_units || []).forEach((unit) => {
    if (!unit?.unit_id) return;
    const zones = (unit.zone_names || []).filter(Boolean);
    if (zones.length === 0) {
      rooms.push({ space_id: unit.unit_id, space_name: unit.unit_name || "Residence", group: "Residences" });
      return;
    }
    zones.forEach((zone) => {
      claimedZones.add(zone);
      rooms.push({
        space_id: `${unit.unit_id}::zone:${zone}`,
        space_name: `${unit.unit_name || "Residence"} — ${zone}`,
        group: "Residences",
      });
    });
  });

  (location.environments || []).forEach((env) => {
    if (!env?.id) return;
    rooms.push({ space_id: `communal:${env.id}`, space_name: env.name || "Communal space", group: "Communal" });
    (env.zone_names || []).forEach((zone) => claimedZones.add(zone));
  });

  (location.workplaces || []).forEach((w) => {
    if (!w?.workplace_id) return;
    const zones = (w.zone_names || []).filter(Boolean);
    if (zones.length === 0) {
      rooms.push({ space_id: `workspace:${w.workplace_id}`, space_name: w.name || "Business", group: "Businesses" });
      return;
    }
    zones.forEach((zone) => {
      claimedZones.add(zone);
      rooms.push({
        space_id: `${w.workplace_id}::zone:${zone}`,
        space_name: `${w.name || "Business"} — ${zone}`,
        group: "Businesses",
      });
    });
  });

  (location.zones || []).forEach((z) => {
    if (!z?.zone_name || claimedZones.has(z.zone_name)) return;
    rooms.push({ space_id: `zone:${z.zone_name}`, space_name: z.zone_name, group: "Rooms of the place" });
  });

  rooms.push({ space_id: "location", space_name: `The whole place — ${location.name}`, group: "Whole place" });
  return rooms;
}

export default function DesignSpacePicker({ locations = [], user, value, onChange }) {
  const options = useMemo(
    () =>
      (locations || []).map((location) => ({
        location,
        editable: canEditLocation(location, user),
        rooms: roomsOf(location),
        owner: locationOwnerEmail(location),
      })),
    [locations, user]
  );

  // Places this account may change come first, so the decorating destination is obvious.
  const ordered = useMemo(
    () => [...options].sort((a, b) => Number(b.editable) - Number(a.editable)),
    [options]
  );

  const selected = options.find((o) => o.location.id === value?.locationId);
  const groups = useMemo(() => {
    const map = new Map();
    (selected?.rooms || []).forEach((room) => {
      if (!map.has(room.group)) map.set(room.group, []);
      map.get(room.group).push(room);
    });
    return [...map.entries()];
  }, [selected]);

  return (
    <div className="space-y-2">
      <label className="text-[11px] text-muted-foreground">Property</label>
      <select
        value={value?.locationId || ""}
        onChange={(e) => {
          const next = options.find((o) => o.location.id === e.target.value);
          const first = next?.rooms?.[0];
          onChange({ locationId: e.target.value, spaceId: first?.space_id || "", spaceName: first?.space_name || "" });
        }}
        className="w-full h-9 rounded-md border border-input bg-transparent px-2 text-xs text-foreground"
      >
        <option value="">Choose a property…</option>
        {ordered.map((o) => (
          <option key={o.location.id} value={o.location.id}>
            {o.location.name}
            {o.editable ? "" : " — not yours"}
          </option>
        ))}
      </select>

      {selected && (
        <>
          <label className="text-[11px] text-muted-foreground">Room or space</label>
          <select
            value={value?.spaceId || ""}
            onChange={(e) => {
              const room = selected.rooms.find((r) => r.space_id === e.target.value);
              onChange({ locationId: selected.location.id, spaceId: e.target.value, spaceName: room?.space_name || "" });
            }}
            className="w-full h-9 rounded-md border border-input bg-transparent px-2 text-xs text-foreground"
          >
            {groups.map(([group, rooms]) => (
              <optgroup key={group} label={group}>
                {rooms.map((r) => (
                  <option key={r.space_id} value={r.space_id}>{r.space_name}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </>
      )}

      {selected && !selected.editable && (
        <p className="flex items-start gap-1.5 text-[11px] text-amber-400/90">
          <Lock className="w-3 h-3 mt-0.5 flex-shrink-0" />
          This place belongs to another account. You can design freely, but only its owner can save a change to it.
        </p>
      )}
      {selected && selected.editable && (
        <p className="flex items-center gap-1.5 text-[11px] text-emerald-400/90">
          <Home className="w-3 h-3" /> This is your place — a finished design can be saved to it.
        </p>
      )}
    </div>
  );
}