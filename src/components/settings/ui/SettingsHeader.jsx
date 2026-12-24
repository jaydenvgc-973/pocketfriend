import React from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";

/**
 * SettingsHeader — the one header used by Settings and every Settings subpage.
 *
 * A subpage always returns to the page that opened it, so the back control is a real
 * destination rather than browser history. The tap area is 44px even though the icon is not.
 */
export default function SettingsHeader({ title, subtitle = null, backTo = "/settings", backLabel = "Back" }) {
  return (
    <div className="fixed top-0 left-0 right-0 z-50 bg-background/85 backdrop-blur-xl border-b border-border px-3 py-2.5 flex items-center gap-2">
      <Link
        to={backTo}
        aria-label={backLabel}
        className="w-11 h-11 -ml-1 flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary/60 transition-colors flex-shrink-0"
      >
        <ArrowLeft className="w-5 h-5" />
      </Link>
      <div className="min-w-0 flex-1">
        <h1 className="text-base font-semibold text-foreground truncate">{title}</h1>
        {subtitle && <p className="text-xs text-muted-foreground truncate">{subtitle}</p>}
      </div>
    </div>
  );
}