import React from "react";
import { Scale } from "lucide-react";
import { courtCaseTypeLabel } from "@/lib/governmentVenues";

/**
 * CourtProgressionBar — the smaller contextual strip beneath the activity strip while a
 * proceeding is under way, following the same pattern the ride's stage controls use.
 *
 * It carries one action: letting the court carry this proceeding on. Beginning a case, and
 * reopening its setup to change roles, stay where they belong — on the main activity strip.
 */
export default function CourtProgressionBar({ courtCase, onContinue = null, disabled = false }) {
  if (!courtCase || !onContinue) return null;
  return (
    <div className="flex items-center gap-2 px-3 py-1.5 border-t border-border bg-primary/10 flex-shrink-0">
      <Scale className="w-3.5 h-3.5 text-primary flex-shrink-0" />
      <span className="flex-1 min-w-0 text-[11px] text-foreground truncate">
        {courtCaseTypeLabel(courtCase.case_type)} under way at the court
      </span>
      <button
        onClick={onContinue}
        disabled={disabled}
        title="Let the court carry the proceeding on — the judge directs the next step"
        className="text-[10px] px-2 py-1 rounded-lg bg-primary text-primary-foreground font-medium flex-shrink-0 disabled:opacity-40"
      >
        Let Them Continue Court
      </button>
    </div>
  );
}