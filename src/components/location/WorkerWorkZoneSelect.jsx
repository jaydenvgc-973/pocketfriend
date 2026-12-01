import React from "react";

/**
 * WorkerWorkZoneSelect — the room a person predominantly works in at THIS workplace.
 *
 * The choices are that workplace's own configured zones exactly as the user set them; the
 * parent property's other rooms, other businesses and its apartments are never offered. A
 * workplace with a single zone is that zone automatically.
 *
 * The same saved assignment is shown both beside the employee's name and inside their
 * employment section, so the two areas can never disagree. It is an ordinary placement
 * preference, not confinement: the person may still work anywhere in the workplace.
 */
export default function WorkerWorkZoneSelect({ zones = [], value = "", onChange, compact = false }) {
  const options = (zones || []).filter(Boolean);
  if (options.length === 0) return null;
  const current = value || (options.length === 1 ? options[0] : "");
  return (
    <div className={`flex items-center gap-2 ${compact ? "" : "pt-0.5"}`}>
      <span className="text-[10px] text-muted-foreground flex-shrink-0">Works in</span>
      <select
        value={current}
        onChange={(e) => onChange?.(e.target.value)}
        title="Where this person predominantly works — they may still work anywhere in this workplace"
        className="flex-1 h-7 rounded-lg bg-card border border-border text-[10px] text-foreground px-2"
      >
        <option value="">Not set</option>
        {options.map((zoneName) => (
          <option key={zoneName} value={zoneName}>{zoneName}</option>
        ))}
      </select>
    </div>
  );
}