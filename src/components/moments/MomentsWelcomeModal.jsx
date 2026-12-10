import { motion } from "framer-motion";
import { X } from "lucide-react";

/**
 * MomentsWelcomeModal — what this page already offers, shown on arrival.
 *
 * Informational only: it explains the existing Calendar, Active Arcs, Progress Goals,
 * Achievements and Story Events. It changes nothing about them, and it is not remembered
 * beyond the visit, so it appears again the next time the page is opened.
 */
const SECTIONS = [
  { title: "Calendar", body: "Keep track of important dates, including character birthdays, and create Story Events." },
  { title: "Active Arcs", body: "Revisit ongoing storylines and pick up where your conversations with characters may have left off." },
  { title: "Progress Goals", body: "Establish goals and keep track of your progress." },
  { title: "Achievements", body: "View your accomplishments and milestones throughout your journey." },
  { title: "Story Events", body: "Public Story Events may appear in The Weekly, where other characters can read about them. Private Story Events are known only to the participants involved." },
];

export default function MomentsWelcomeModal({ open, onClose }) {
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
        className="fixed z-[71] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[92%] max-w-md bg-card border border-border rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
      >
        <div className="flex items-start justify-between gap-2 px-5 pt-5 pb-2 flex-shrink-0">
          <h2 className="text-base font-bold text-foreground">Welcome to Moments</h2>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-secondary flex-shrink-0" aria-label="Close">
            <X className="w-4 h-4 text-muted-foreground" />
          </button>
        </div>
        <div className="px-5 pb-2 overflow-y-auto space-y-3">
          {SECTIONS.map((section) => (
            <div key={section.title}>
              <p className="text-xs font-semibold text-foreground">{section.title}</p>
              <p className="text-xs text-muted-foreground leading-relaxed mt-0.5">{section.body}</p>
            </div>
          ))}
        </div>
        <div className="p-4 flex-shrink-0">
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