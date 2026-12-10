import { Plane } from "lucide-react";
import { vacationRemaining } from "@/lib/vacationRemaining";

/**
 * VacationRemaining — the remaining vacation time, read from the vacation the app has
 * already established (the character's own hotel stay and its established duration).
 *
 * Shown only while Vacation Mode is on and an established end exists. It is the same
 * information in the Character Profile and in the Scenes Life Needs modal.
 */
export default function VacationRemaining({ character, location, showDestination = false, className = "" }) {
  const remaining = vacationRemaining(character, location);
  if (!remaining) return null;
  return (
    <div className={`rounded-xl border border-border bg-secondary/40 p-3 ${className}`}>
      <div className="flex items-center gap-2">
        <Plane className="w-3.5 h-3.5 text-primary flex-shrink-0" />
        <p className="text-[11px] font-semibold text-foreground uppercase tracking-wider">Remaining Vacation Time</p>
      </div>
      <p className="text-xs text-foreground mt-1">{remaining.remainingLabel}</p>
      <p className="text-[11px] text-muted-foreground mt-0.5">{remaining.endLabel}</p>
      {showDestination && (remaining.destinationName || remaining.spaceName) && (
        <p className="text-[11px] text-muted-foreground mt-1">
          {[remaining.spaceName, remaining.destinationName].filter(Boolean).join(", ")}
        </p>
      )}
    </div>
  );
}