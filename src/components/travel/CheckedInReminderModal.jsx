import React from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { Hotel, X } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * CheckedInReminderModal — you are already staying somewhere.
 *
 * Shown when the user, who is checked into a hotel inside a Destination, tries to enter a
 * place outside that Destination with their own presence. It prevents that change and
 * explains the actual circumstances, naming the real hotel and the real destination from
 * the stay record. Informational only: dismissing it changes nothing.
 *
 * It is never shown for movement inside the Destination, for sending characters without
 * the user, for viewing a location, or for an authorised departure.
 */
export default function CheckedInReminderModal({ stay, onClose }) {
  if (!stay) return null;

  const hotelName = stay.hotel_name || stay.location_name || "your hotel";
  const destinationName = stay.destination?.name || stay.location_name || "this destination";

  return createPortal(
    <div className="fixed inset-0 z-[197] flex items-end sm:items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-card border border-border p-5 space-y-4"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center">
              <Hotel className="w-4 h-4 text-primary" />
            </div>
            <h3 className="text-sm font-bold text-foreground">You Are Currently Checked In</h3>
          </div>
          <button onClick={onClose} aria-label="Close" className="p-1 hover:bg-secondary rounded-lg transition-colors">
            <X className="w-4 h-4 text-muted-foreground" />
          </button>
        </div>

        <p className="text-xs text-foreground/90 leading-relaxed">
          You are currently staying at {hotelName} in {destinationName}.
        </p>
        <p className="text-xs text-muted-foreground leading-relaxed">
          You must depart your current destination through Plane or Next Scene before traveling to a location outside this destination.
        </p>
        <p className="text-xs text-muted-foreground leading-relaxed">
          You can still send characters without you, or view other locations without changing your presence.
        </p>

        <Button onClick={onClose} className="w-full rounded-xl">OK</Button>
      </motion.div>
    </div>,
    document.body
  );
}