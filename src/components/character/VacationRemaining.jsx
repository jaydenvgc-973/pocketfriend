import { Plane } from "lucide-react";
import { vacationRemaining } from "@/lib/vacationRemaining";

/**
 * VacationRemaining — the remaining vacation time, read from the vacation the app has
 * already established (the character's own hotel stay and its established duration).
 *
 * The selected VACATION DESTINATION is shown as the destination. The room or space they are
 * staying in is shown separately as the accommodation — a room number never replaces the
 * destination the user chose. Nothing is shown once Vacation Mode is off, so ending the
 * vacation removes the vacation information everywhere at once.
 */
export default function VacationRemaining({ character, location, destinationName = null, showDestination = false, className = "" }) {
  if (character?.vacation_mode !== true) return null;
  const remaining = vacationRemaining(character, location);
  const destination = destinationName || remaining?.destinationName || null;
  const space = remaining?.spaceName || null;
  if (!remaining && !destination) return null;

  return (
    <div className={`rounded-xl border border-border bg-secondary/40 p-3 ${className}`}>
      <div className="flex items-center gap-2">
        <Plane className="w-3.5 h-3.5 text-primary flex-shrink-0" />
        <p className="text-[11px] font-semibold text-foreground uppercase tracking-wider">Remaining Vacation Time</p>
      </div>
      {remaining ? (
        <>
          <p className="text-xs text-foreground mt-1">{remaining.remainingLabel}</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">{remaining.endLabel}</p>
        </>
      ) : (
        <p className="text-[11px] text-muted-foreground mt-1">The end of this vacation is not established yet.</p>
      )}
      {showDestination && destination && (
        <p className="text-[11px] text-muted-foreground mt-1">
          Destination: <span className="text-foreground">{destination}</span>
        </p>
      )}
      {showDestination && space && (
        <p className="text-[11px] text-muted-foreground mt-0.5">
          Staying in: <span className="text-foreground">{space}</span>
        </p>
      )}
    </div>
  );
}