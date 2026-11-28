import React from "react";
import { Plus } from "lucide-react";
import { AnimatePresence } from "framer-motion";

/**
 * WorldsSection — the Worlds block above the ordinary location groups.
 *
 * A World is an expansive environment (a city, a district, a campus) held on the
 * location record's own designation, so a shared World stays visitable for every
 * account it is shared with. The + Add control belongs to the admin account alone;
 * the section itself appears for anyone who can reach a World.
 */
export default function WorldsSection({ worlds = [], isAdmin, onAdd, renderCard }) {
  if (!isAdmin && worlds.length === 0) return null;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between px-1">
        <div className="flex items-baseline gap-2">
          <h2 className="text-xs font-semibold text-primary uppercase tracking-wider">🌍 Worlds</h2>
          <span className="text-[10px] text-muted-foreground/60">{worlds.length}</span>
        </div>
        {isAdmin && (
          <button
            onClick={onAdd}
            className="flex items-center gap-1 text-[11px] font-medium text-primary hover:text-primary/80"
          >
            <Plus className="w-3.5 h-3.5" /> Add
          </button>
        )}
      </div>
      {worlds.length === 0 ? (
        <p className="text-xs text-muted-foreground px-1">
          No Worlds yet. A World is an expansive environment built from the categories inside it.
        </p>
      ) : (
        <AnimatePresence>{worlds.map(renderCard)}</AnimatePresence>
      )}
    </div>
  );
}