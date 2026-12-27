import React from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { Car, PawPrint, Bus } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * MissingBelongingModal — the owner has not recorded the thing this activity needs.
 *
 * It says what is missing and where to add it, and offers Cancel. Cancelling changes
 * nothing: no car or pet is invented, nobody is charged, and the scene stays as it was.
 */
export default function MissingBelongingModal({ open, kind, ownerName, isUser = false, onClose }) {
  if (!open) return null;
  const isTransport = kind === "transport";
  const isCar = kind === "car";
  const Icon = isTransport ? Bus : isCar ? Car : PawPrint;
  const what = isCar ? "a car" : "a pet";
  const heading = isTransport ? "Service Not Available" : isCar ? "No Car Available" : "No Pet Available";
  // The traveller is arranging transport, not configuring a World: this says the service is
  // unavailable here and offers the other options, and nothing about infrastructure.
  const body = isTransport
    ? "This transportation service is unavailable at your current location. Please select another available transportation option."
    : isUser
    ? `You do not have ${what}. Please visit your profile to add one — your own ${what} lives in the User Profile.`
    : `This character does not have ${what}. Please visit the character's profile to add one.`;

  return createPortal(
    <div className="fixed inset-0 z-[196] flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl bg-card border border-border p-5 space-y-3"
      >
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center">
            <Icon className="w-4 h-4 text-primary" />
          </div>
          <p className="text-sm font-bold text-foreground">{heading}</p>
        </div>
        <p className="text-xs text-muted-foreground leading-relaxed">{body}</p>
        <div className="flex justify-end">
          <Button variant="ghost" onClick={onClose} className="rounded-xl">Cancel</Button>
        </div>
      </motion.div>
    </div>,
    document.body
  );
}