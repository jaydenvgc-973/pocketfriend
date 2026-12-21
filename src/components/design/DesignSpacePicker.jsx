import React, { useMemo } from "react";
import { Home, Lock } from "lucide-react";
import { canEditLocation, locationOwnerEmail } from "@/lib/locationEditingAuthority";

/**
 * DesignSpacePicker — which actual space is being decorated.
 *
 * Only places this account may change are offered. A shared residence a character lives in
 * belongs to whoever owns that place, so living there is not an invitation to redecorate it.
 */
export default function DesignSpacePicker({ locations = [], user, value, onChange }) {
  const options = useMemo(() => {
    return (locations || []).map((location) => {
      const editable = canEditLocation(location, user);
      const spaces = [];
      (location.residential_units || []).forEach((u) => {
        if (u?.unit_id) spaces.push({ space_id: u.unit_id, space_name: u.unit_name || 'Residence' });
      });
      (location.workplaces || []).forEach((w) => {
        if (w?.workplace_id) spaces.push({ space_id: `workspace:${w.workplace_id}`, space_name: w.name || 'Workspace' });
      });
      (location.environments || []).forEach((e) => {
        if (e?.id) spaces.push({ space_id: `communal:${e.id}`, space_name: e.name || 'Communal space' });
      });
      (location.zones || []).forEach((z) => {
        if (z?.zone_name) spaces.push({ space_id: `zone:${z.zone_name}`, space_name: z.zone_name });
      });
      return { location, editable, spaces, owner: locationOwnerEmail(location) };
    });
  }, [locations, user]);

  const selected = options.find((o) => o.location.id === value?.locationId);

  return (
    <div className="space-y-2">
      <label className="text-[11px] text-muted-foreground">Place</label>
      <select
        value={value?.locationId || ""}
        onChange={(e) => {
          const next = options.find((o) => o.location.id === e.target.value);
          onChange({ locationId: e.target.value, spaceId: next?.spaces[0]?.space_id || "", spaceName: next?.spaces[0]?.space_name || "" });
        }}
        className="w-full h-9 rounded-md border border-input bg-transparent px-2 text-xs text-foreground"
      >
        <option value="">Choose a place…</option>
        {options.map((o) => (
          <option key={o.location.id} value={o.location.id}>
            {o.location.name}{o.editable ? "" : " — not yours"}
          </option>
        ))}
      </select>

      {selected && selected.spaces.length > 0 && (
        <>
          <label className="text-[11px] text-muted-foreground">Space</label>
          <select
            value={value?.spaceId || ""}
            onChange={(e) => {
              const space = selected.spaces.find((s) => s.space_id === e.target.value);
              onChange({ locationId: selected.location.id, spaceId: e.target.value, spaceName: space?.space_name || "" });
            }}
            className="w-full h-9 rounded-md border border-input bg-transparent px-2 text-xs text-foreground"
          >
            {selected.spaces.map((s) => (
              <option key={s.space_id} value={s.space_id}>{s.space_name}</option>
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