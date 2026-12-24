import React from "react";

/** The small uppercase label that names a group of settings rows. */
export default function SettingsSectionLabel({ children, className = "" }) {
  return (
    <p className={`text-[11px] font-semibold text-muted-foreground uppercase tracking-widest px-1 ${className}`}>
      {children}
    </p>
  );
}