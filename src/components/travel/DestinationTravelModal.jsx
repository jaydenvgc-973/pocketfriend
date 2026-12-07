import React from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { Plane, X } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * DestinationTravelModal — what a Destination needs before anyone travels there.
 *
 * Informational only. It explains the two established ways to reach a Destination: the
 * character's own Vacation Mode in their Character Profile, or travelling together through
 * Scenes by plane (or Next Scene). Opening or dismissing it changes nothing.
 */
export default function DestinationTravelModal({ open, onClose }) {
  if (!open) return null;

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
              <Plane className="w-4 h-4 text-primary" />
            </div>
            <h3 className="text-sm font-bold text-foreground">Destination Travel</h3>
          </div>
          <button onClick={onClose} aria-label="Close" className="p-1 hover:bg-secondary rounded-lg transition-colors">
            <X className="w-4 h-4 text-muted-foreground" />
          </button>
        </div>

        <p className="text-xs text-foreground/90 leading-relaxed">
          Destination locations require special travel arrangements.
        </p>

        <div className="space-y-1">
          <p className="text-[11px] font-semibold text-foreground">Vacation Mode</p>
          <p className="text-xs text-muted-foreground leading-relaxed">
            To send a character on vacation, open their Character Profile and activate Vacation Mode. Select their vacation destination, where they will be staying, and the duration of their vacation.
          </p>
        </div>

        <div className="space-y-1">
          <p className="text-[11px] font-semibold text-foreground">Travel Together Through Scenes</p>
          <p className="text-xs text-muted-foreground leading-relaxed">
            To travel to a destination with a character through Scenes, visit an airport together and travel by plane. You may also use the Next Scene option.
          </p>
          <p className="text-xs text-muted-foreground leading-relaxed">
            When entering or leaving a destination through Scenes, Plane and Next Scene are the available transition options.
          </p>
        </div>

        <Button onClick={onClose} className="w-full rounded-xl">OK</Button>
      </motion.div>
    </div>,
    document.body
  );
}