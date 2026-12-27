import React from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { Plane } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * DestinationWorldReminder — shown once, at the moment an administrator turns the Destination
 * designation ON for a World.
 *
 * It is information only. Acknowledging it changes nothing: the designation stays selected,
 * everything already entered stays entered, and the existing save workflow is exactly as it
 * was. No airport or transportation service is created, and nothing is required to exist
 * before the World can be saved — the World may need to exist first, so its airport can be
 * added inside it.
 */
export default function DestinationWorldReminder({ open, onClose }) {
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[196] flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl bg-card border border-border p-5 space-y-3"
      >
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center flex-shrink-0">
            <Plane className="w-4 h-4 text-primary" />
          </div>
          <p className="text-sm font-bold text-foreground">Destination World Transportation</p>
        </div>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Destination Worlds require an airport for arrivals and departures. Remember to add an
          airport within this World to support airport-to-airport travel.
        </p>
        <p className="text-xs text-muted-foreground leading-relaxed">
          You may also want to establish internal transportation services, such as taxis, buses,
          trains, boats or other available transportation options, so travelers can move between
          locations within this World.
        </p>
        <div className="flex justify-end">
          <Button onClick={onClose} className="rounded-xl">Got It</Button>
        </div>
      </motion.div>
    </div>,
    document.body
  );
}