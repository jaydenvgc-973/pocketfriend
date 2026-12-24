import React from "react";

/**
 * SettingsGroup — the rounded charcoal container that holds related rows, separated by
 * subtle dividing lines instead of a gap between every item.
 */
export default function SettingsGroup({ children, className = "" }) {
  return (
    <div className={`rounded-2xl bg-card border border-border overflow-hidden divide-y divide-border/70 ${className}`}>
      {children}
    </div>
  );
}