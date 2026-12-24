import React from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";

/**
 * SettingsNavRow — one navigation row: a purple outline icon, the title, secondary text and
 * a right-facing chevron. It renders a Link when given `to`, a button when given `onClick`,
 * and a plain, dimmed row when it is unavailable to this account.
 */
export default function SettingsNavRow({ icon: Icon, title, subtitle, to, onClick, disabled = false }) {
  const body = (
    <>
      <div className="w-9 h-9 rounded-xl border border-primary/25 bg-primary/5 flex items-center justify-center flex-shrink-0">
        {Icon ? <Icon className="w-4 h-4 text-primary" /> : null}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-foreground break-words">{title}</p>
        {subtitle ? <p className="text-xs text-muted-foreground mt-0.5 break-words">{subtitle}</p> : null}
      </div>
      <ChevronRight className="w-4 h-4 text-muted-foreground/60 flex-shrink-0" />
    </>
  );

  const className = `flex items-center gap-3 px-3.5 py-3 min-h-[56px] text-left transition-colors ${
    disabled ? "opacity-60" : "hover:bg-secondary/40"
  }`;

  if (disabled) return <div className={className}>{body}</div>;
  if (to) return <Link to={to} className={className}>{body}</Link>;
  return (
    <button type="button" onClick={onClick} className={`w-full ${className}`}>
      {body}
    </button>
  );
}