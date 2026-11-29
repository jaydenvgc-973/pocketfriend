import { Home } from "lucide-react";
import { SHARED_RESIDENCE_VENUE_TYPE } from "@/lib/sharedResidency";

/**
 * Shared Residence — a capability stored in the location's own venue types.
 *
 * A property designated here may house characters from other accounts: campus housing,
 * a shared building. The designation lives on the authoritative location record, so every
 * authorized account reads the same answer — it is never decided by who is looking.
 */
export default function SharedResidenceToggle({ venueTypes, onChange }) {
  const types = venueTypes || [];
  const selected = types.includes(SHARED_RESIDENCE_VENUE_TYPE);

  return (
    <div>
      <label className="text-xs text-muted-foreground uppercase tracking-wider mb-2 block">Shared Residence</label>
      <p className="text-xs text-muted-foreground mb-2">
        Characters from other accounts may live here. Every account sees this same designation.
      </p>
      <button
        type="button"
        onClick={() => onChange(
          selected
            ? types.filter((v) => v !== SHARED_RESIDENCE_VENUE_TYPE)
            : [...types, SHARED_RESIDENCE_VENUE_TYPE]
        )}
        className={`w-full flex items-center gap-2 py-2 px-3 rounded-xl text-xs border transition-colors text-left ${
          selected
            ? "bg-primary text-primary-foreground border-primary"
            : "bg-card border-border text-muted-foreground hover:border-primary/40"
        }`}
      >
        <Home className="w-3.5 h-3.5" />
        Shared Residence — characters from other accounts may live here
      </button>
    </div>
  );
}