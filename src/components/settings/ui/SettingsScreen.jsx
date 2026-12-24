import React from "react";
import BottomNav from "@/components/BottomNav";

/**
 * SettingsScreen — the shared page frame for Settings and its subpages.
 *
 * One column, capped for tablets and desktop, with the bottom padding every screen needs so
 * the last row clears the bottom navigation. Nothing here scrolls sideways.
 */
export default function SettingsScreen({ children, showNav = true }) {
  return (
    <div className="min-h-screen bg-background pt-20 pb-28 overflow-x-hidden">
      <div className="max-w-lg mx-auto px-4 py-5 space-y-5">{children}</div>
      {showNav && <BottomNav />}
    </div>
  );
}