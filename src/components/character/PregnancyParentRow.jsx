import React from "react";

/**
 * PregnancyParentRow — one established parent in the pregnancy interface.
 *
 * Shows the person's existing profile image and established name. The record's internal
 * identifier is never shown: the interface always speaks in names.
 */
export default function PregnancyParentRow({ label, name, imageUrl, action = null }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-border bg-secondary/30 p-2">
      {imageUrl ? (
        <img src={imageUrl} alt={name || ""} className="w-9 h-9 rounded-full object-cover shrink-0" />
      ) : (
        <div className="w-9 h-9 rounded-full bg-secondary flex items-center justify-center text-[11px] font-semibold text-muted-foreground shrink-0">
          {(name || "?").slice(0, 1).toUpperCase()}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="text-xs text-foreground truncate">{name || "Not recorded"}</p>
      </div>
      {action}
    </div>
  );
}