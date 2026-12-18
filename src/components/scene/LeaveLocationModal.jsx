import { motion, AnimatePresence } from "framer-motion";
import { createPortal } from "react-dom";
import { X, MapPin, LogOut, DoorOpen } from "lucide-react";
import { resolveAvatar } from "@/lib/avatarRegistry";

/**
 * LeaveLocationModal
 *
 * The scene's exit confirmation. The same component serves both situations:
 *  - the account holder is physically here (userAbsent = false), and
 *  - the characters were sent to this place without them (userAbsent = true).
 *
 * When the user is absent nobody is "left behind" by them and nobody "stays here" —
 * the only question is whether the people who traveled remain at their destination
 * or return to where they came from. Dismissing the modal continues the scene.
 */
export default function LeaveLocationModal({ isOpen, onClose, locationName, broughtCharacters, onLeaveWithChars, onLeaveCharactersBehind, onStayHere, userAbsent = false }) {
  if (!isOpen) return null;

  const firstNames = broughtCharacters.map(c => c.name.split(" ")[0]).join(", ");

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[100] flex items-end justify-center bg-black/60"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: 100, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 100, opacity: 0 }}
            transition={{ type: "spring", damping: 28, stiffness: 280 }}
            onClick={e => e.stopPropagation()}
            className="w-full max-w-lg bg-card border border-border rounded-t-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  {userAbsent ? `Stop watching ${locationName}?` : `Leave ${locationName}?`}
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {userAbsent ? "What happens to the people you sent?" : "What happens to the others?"}
                </p>
              </div>
              <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
                <X className="w-4 h-4" />
              </button>
            </div>

            {broughtCharacters.length > 0 && (
              <div className="flex gap-2 pb-2">
                {broughtCharacters.map(c => (
                  <div key={c.id} className="flex flex-col items-center gap-1">
                    <div className="w-9 h-9 rounded-full bg-secondary border border-border overflow-hidden flex items-center justify-center">
                      {resolveAvatar(c)
                        ? <img src={resolveAvatar(c)} alt={c.name} className="w-full h-full object-cover" />
                        : <span className="text-xs font-bold text-foreground">{c.name?.[0]}</span>
                      }
                    </div>
                    <span className="text-[9px] text-muted-foreground truncate max-w-[48px]">{c.name.split(" ")[0]}</span>
                  </div>
                ))}
              </div>
            )}

            {userAbsent ? (
              <div className="space-y-2.5">
                {/* LEAVE THEM THERE — the people who traveled stay at their destination.
                    Their committed location, unit and presence are untouched; their own
                    schedules, needs and routines keep applying as normal. */}
                <button
                  onClick={onLeaveCharactersBehind}
                  className="w-full flex items-start gap-3 p-3.5 rounded-xl border border-border hover:border-amber-500/40 hover:bg-amber-500/5 transition-all text-left group"
                >
                  <div className="w-8 h-8 rounded-lg bg-secondary flex items-center justify-center flex-shrink-0 group-hover:bg-amber-500/10 transition-colors">
                    <MapPin className="w-4 h-4 text-muted-foreground group-hover:text-amber-400" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-foreground">Leave them there</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {firstNames} stay at {locationName}. Their cards will show them here.
                    </p>
                  </div>
                </button>

                {/* LEAVE — the people who traveled return to where they came from. */}
                <button
                  onClick={onLeaveWithChars}
                  className="w-full flex items-start gap-3 p-3.5 rounded-xl border border-border hover:border-primary/50 hover:bg-primary/5 transition-all text-left group"
                >
                  <div className="w-8 h-8 rounded-lg bg-secondary flex items-center justify-center flex-shrink-0 group-hover:bg-primary/10 transition-colors">
                    <LogOut className="w-4 h-4 text-muted-foreground group-hover:text-primary" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-foreground">Leave</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {firstNames} return to where they came from.
                    </p>
                  </div>
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {/* Leave WITH characters */}
                <button
                  onClick={onLeaveWithChars}
                  className="w-full flex items-start gap-3 p-3.5 rounded-xl border border-border hover:border-primary/50 hover:bg-primary/5 transition-all text-left group"
                >
                  <div className="w-8 h-8 rounded-lg bg-secondary flex items-center justify-center flex-shrink-0 group-hover:bg-primary/10 transition-colors">
                    <LogOut className="w-4 h-4 text-muted-foreground group-hover:text-primary" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-foreground">
                      {broughtCharacters.length > 0
                        ? `Leave together`
                        : "Leave"}
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {broughtCharacters.length > 0
                        ? `${firstNames} will return home or go where they're scheduled.`
                        : "You leave the location."}
                    </p>
                  </div>
                </button>

                {/* Leave characters BEHIND — always present, so leaving always offers
                    the same three choices. With nobody here with you there is no one to
                    leave behind, and the option says so instead of disappearing. */}
                <button
                  onClick={onLeaveCharactersBehind}
                  disabled={broughtCharacters.length === 0}
                  className={`w-full flex items-start gap-3 p-3.5 rounded-xl border border-border transition-all text-left group ${broughtCharacters.length === 0 ? "opacity-45 cursor-not-allowed" : "hover:border-amber-500/40 hover:bg-amber-500/5"}`}
                >
                  <div className="w-8 h-8 rounded-lg bg-secondary flex items-center justify-center flex-shrink-0 group-hover:bg-amber-500/10 transition-colors">
                    <MapPin className="w-4 h-4 text-muted-foreground group-hover:text-amber-400" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-foreground">Leave them here</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {broughtCharacters.length > 0
                        ? `${firstNames} stay at ${locationName}. Their card will show them here.`
                        : `Nobody came with you, so there is no one to leave behind at ${locationName}.`}
                    </p>
                  </div>
                </button>

                {/* STAY HERE — close the Scenes page without leaving the place.
                    Nobody's location or presence changes: only the page does. */}
                <button
                  onClick={onStayHere}
                  className="w-full flex items-start gap-3 p-3.5 rounded-xl border border-border hover:border-primary/50 hover:bg-primary/5 transition-all text-left group"
                >
                  <div className="w-8 h-8 rounded-lg bg-secondary flex items-center justify-center flex-shrink-0 group-hover:bg-primary/10 transition-colors">
                    <DoorOpen className="w-4 h-4 text-muted-foreground group-hover:text-primary" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-foreground">Stay here</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Leave the Scenes page, but you and the other characters remain at {locationName}.
                    </p>
                  </div>
                </button>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}