import React from "react";

/**
 * ResidentSleepingZoneSelect — the room a resident normally sleeps in at THIS residence.
 *
 * The choices are the residence's own rooms and zones exactly as the user configured
 * them; nothing is invented and no second list of rooms is kept. A residence with a
 * single zone is that zone automatically, without a manual choice.
 *
 * The assignment is the resident's usual room, never a restriction: several residents may
 * share the same room, and a character may still fall asleep somewhere else. It changes no
 * housing status and is not a housing change.
 */
export default function ResidentSleepingZoneSelect({ zones = [], value = "", onChange }) {
  const options = (zones || []).map((z) => z.zone_name).filter(Boolean);
  if (options.length === 0) return null;
  const current = value || (options.length === 1 ? options[0] : "");
  return (
    <div className="flex items-center gap-2">
      <span className="text-[10px] text-muted-foreground flex-shrink-0">Sleeps in</span>
      <select
        value={current}
        onChange={(e) => onChange?.(e.target.value)}
        className="flex-1 h-8 rounded-lg bg-card border border-border text-xs text-foreground px-2"
      >
        <option value="">Not set</option>
        {options.map((zoneName) => (
          <option key={zoneName} value={zoneName}>{zoneName}</option>
        ))}
      </select>
    </div>
  );
}