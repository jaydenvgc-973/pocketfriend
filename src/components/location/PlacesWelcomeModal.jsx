import { motion } from "framer-motion";
import { X } from "lucide-react";

/**
 * PlacesWelcomeModal — what this page is for, shown on arrival.
 *
 * Informational only: it explains that locations are created and managed here. It changes
 * nothing about location creation, editing, ownership or sharing, and it is not remembered
 * beyond the visit, so it appears again the next time the page is opened.
 */
export default function PlacesWelcomeModal({ open, onClose }) {
  if (!open) return null;
  return (
    <>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        onClick={onClose}
        className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm"
      />
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="fixed z-[71] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[92%] max-w-md bg-card border border-border rounded-2xl shadow-2xl overflow-hidden flex flex-col"
      >
        <div className="flex items-start justify-between gap-2 px-5 pt-5 pb-2">
          <h2 className="text-base font-bold text-foreground">Welcome to Places</h2>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-secondary flex-shrink-0" aria-label="Close">
            <X className="w-4 h-4 text-muted-foreground" />
          </button>
        </div>
        <div className="px-5 pb-2">
          <p className="text-xs text-muted-foreground leading-relaxed">
            Create and manage locations throughout your world. Build homes, businesses, recreational spaces,
            community locations, and entire Worlds for your characters to explore and experience.
          </p>
        </div>
        <div className="p-4">
          <button
            onClick={onClose}
            className="w-full py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors"
          >
            Close
          </button>
        </div>
      </motion.div>
    </>
  );
}