import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { BedDouble, LogOut } from "lucide-react";

/**
 * HotelCheckoutModal — Check Out, applied only to the individuals the user actually picks.
 *
 * The list holds only the people who can legitimately check out here: the account holder
 * when they hold an active accommodation at this property, and characters belonging to
 * their own account who hold one. Nobody is pre-selected, and a shared room never means
 * everyone in it leaves.
 */
export default function HotelCheckoutModal({
  hotelName,
  guests = [],
  onConfirm,
  onClose,
  saving = false,
  error = null,
}) {
  const [selectedIds, setSelectedIds] = useState(() => new Set());

  const toggle = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const chosen = guests.filter((g) => selectedIds.has(g.id));

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => !saving && onClose?.()}>
      <div className="w-full sm:max-w-md max-h-[88vh] overflow-y-auto bg-card border border-border rounded-t-2xl sm:rounded-2xl p-4 space-y-3" onClick={(e) => e.stopPropagation()}>
        <div>
          <h3 className="text-sm font-bold text-foreground flex items-center gap-1.5">
            <LogOut className="w-4 h-4 text-primary" /> Check out
          </h3>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Choose exactly who is checking out of {hotelName}. Everyone else keeps their room.
          </p>
        </div>

        <div className="space-y-1">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Staying here</p>
          <div className="space-y-1">
            {guests.length === 0 && (
              <p className="text-xs text-muted-foreground py-2">No one you can check out is staying here.</p>
            )}
            {guests.map((guest) => {
              const checked = selectedIds.has(guest.id);
              return (
                <button
                  key={guest.id}
                  onClick={() => toggle(guest.id)}
                  disabled={saving}
                  className={`w-full flex items-center gap-2 p-2 rounded-xl border text-left transition-colors ${checked ? "border-primary bg-primary/10" : "border-border bg-secondary/50"}`}
                >
                  <span className={`w-4 h-4 rounded border flex items-center justify-center text-[10px] flex-shrink-0 ${checked ? "bg-primary border-primary text-primary-foreground" : "border-border"}`}>
                    {checked ? "✓" : ""}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm text-foreground truncate">
                      {guest.name}{guest.isUser ? " (you)" : ""}
                    </span>
                    <span className="block text-[10px] text-muted-foreground truncate flex items-center gap-1">
                      <BedDouble className="w-2.5 h-2.5" /> {guest.unit_name}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {error && <p className="text-[11px] text-destructive">{error}</p>}

        <div className="flex gap-2">
          <Button variant="outline" className="flex-1" onClick={() => !saving && onClose?.()} disabled={saving}>Cancel</Button>
          <Button
            className="flex-1"
            disabled={saving || chosen.length === 0}
            onClick={() => onConfirm?.(chosen)}
          >
            {saving ? "Checking out…" : "Check out selected"}
          </Button>
        </div>
      </div>
    </div>
  );
}