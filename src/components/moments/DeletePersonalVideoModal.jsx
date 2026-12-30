import React from "react";
import { motion } from "framer-motion";
import { Trash2 } from "lucide-react";

/**
 * The one confirmation used by both libraries, because they act on the same saved video.
 */
export default function DeletePersonalVideoModal({ title, onCancel, onConfirm, deleting }) {
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4" onClick={onCancel}>
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.95, opacity: 0 }}
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-sm bg-card border border-border rounded-2xl p-5 space-y-4"
      >
        <div className="flex items-start gap-3">
          <Trash2 className="w-5 h-5 text-destructive flex-shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">Delete Memory Montage?</p>
            <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">
              Are you sure you want to delete this video? It will be permanently removed from My
              Memory Montages and your DiGi TV Personal Videos. Your original photos and memories
              will not be deleted.
            </p>
            {title && <p className="text-xs text-foreground/70 mt-2 truncate">{title}</p>}
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={onCancel}
            disabled={deleting}
            className="flex-1 min-h-11 rounded-xl border border-border text-sm text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={deleting}
            className="flex-1 min-h-11 rounded-xl bg-destructive text-destructive-foreground text-sm font-medium disabled:opacity-50"
          >
            {deleting ? "Deleting…" : "Delete Video"}
          </button>
        </div>
      </motion.div>
    </div>
  );
}