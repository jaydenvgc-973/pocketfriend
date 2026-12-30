import { useState } from "react";
import { ChevronDown, Users } from "lucide-react";

/**
 * CollapsibleSimulateInteraction — the existing Simulate Interaction tool, folded away until it
 * is wanted. The tool itself is not modified or re-created: its own component stays mounted
 * inside this wrapper, so a description and participant selection typed before collapsing are
 * still there when it is opened again.
 */
export default function CollapsibleSimulateInteraction({ children }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="rounded-2xl border border-primary/30 bg-primary/5 overflow-hidden">
      <button
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="w-full min-h-12 px-4 py-3 flex items-center gap-2 text-left"
      >
        <Users className="w-4 h-4 text-primary flex-shrink-0" />
        <span className="text-sm font-semibold text-foreground">Simulate Interaction</span>
        <ChevronDown
          className={`w-4 h-4 text-primary ml-auto flex-shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      <div className={open ? "px-1 pb-1" : "hidden"}>{children}</div>
    </div>
  );
}