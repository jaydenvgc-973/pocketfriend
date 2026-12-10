import { useState } from "react";
import { motion } from "framer-motion";
import { X, MapPin, Loader2 } from "lucide-react";
import { moveParticipantsToSpace } from "@/lib/sportActivityMovement";

/**
 * SportSpacePickerModal — which approved recreational space this activity happens in.
 *
 * Shown only when the property already holds MORE THAN ONE space that provides the chosen
 * sporting activity. The spaces listed are the ones that actually exist and provide it, read
 * from the records Places already keeps. Nothing is created and nothing is guessed.
 *
 * The activity is not performed until a space is chosen: confirming here moves the scene and
 * the participants to that space first.
 */
export default function SportSpacePickerModal({
  open,
  action,
  spaces = [],
  onClose,
  onReady,
  base44,
  location,
  participants = [],
  setActiveZone,
  changeSpace,
}) {
  const [moving, setMoving] = useState(null);
  if (!open) return null;

  // The chosen space is entered FIRST — the scene, the participants and their authoritative
  // presence — and only then does the activity itself run.
  const choose = async (space) => {
    if (moving) return;
    setMoving(space.spaceId);
    try {
      await moveParticipantsToSpace(space, { base44, location, participants, setActiveZone, changeSpace });
      onReady?.({ ...action, sport_here: true, sport_spaces: [] });
    } finally {
      setMoving(null);
    }
  };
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
        className="fixed z-[71] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[92%] max-w-sm bg-card border border-border rounded-2xl shadow-2xl overflow-hidden"
      >
        <div className="flex items-start justify-between gap-2 px-4 pt-4 pb-2">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground truncate">
              {action?.emoji} {action?.label}
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">Where should this take place?</p>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-secondary flex-shrink-0" aria-label="Close">
            <X className="w-4 h-4 text-muted-foreground" />
          </button>
        </div>
        <div className="px-3 pb-3 max-h-72 overflow-y-auto space-y-1.5">
          {spaces.map((space) => (
            <button
              key={space.spaceId}
              onClick={() => choose(space)}
              disabled={!!moving}
              className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl bg-secondary/60 border border-border hover:border-primary/40 text-left transition-colors disabled:opacity-60"
            >
              {moving === space.spaceId
                ? <Loader2 className="w-3.5 h-3.5 text-primary flex-shrink-0 animate-spin" />
                : <MapPin className="w-3.5 h-3.5 text-primary flex-shrink-0" />}
              <div className="min-w-0">
                <p className="text-xs font-medium text-foreground truncate">{space.label}</p>
                {space.zoneName && space.zoneName !== space.label && (
                  <p className="text-[10px] text-muted-foreground truncate">{space.zoneName}</p>
                )}
              </div>
            </button>
          ))}
        </div>
        <div className="px-3 pb-3">
          <button
            onClick={onClose}
            className="w-full py-2 rounded-xl border border-border text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            Cancel
          </button>
        </div>
      </motion.div>
    </>
  );
}