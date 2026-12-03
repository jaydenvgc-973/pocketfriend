import React, { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { X } from "lucide-react";
import { base44 } from "@/api/base44Client";
import PregnancyPanel from "@/components/character/PregnancyPanel";

/**
 * RecordPregnancyModal — the EXISTING pregnancy interface, opened over Scenes.
 *
 * It reads the character's own record every time it opens, so a pregnancy the encounter
 * already established is retrieved and populated rather than recorded a second time.
 * The panel is the single shared interface: the same one the character profile uses.
 */
export default function RecordPregnancyModal({ open, characterId, onClose, onSaved }) {
  const [character, setCharacter] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!characterId) return;
    const rows = await base44.entities.Character.filter({ id: characterId }, null, 1).catch(() => []);
    setCharacter(rows?.[0] || null);
    setLoading(false);
  }, [characterId]);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    load();
  }, [open, load]);

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[197] flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[85vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-card border border-border p-5 space-y-3"
      >
        <div className="flex items-center justify-between">
          <p className="text-sm font-bold text-foreground">Pregnancy</p>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X className="w-4 h-4" />
          </button>
        </div>
        {loading ? (
          <p className="text-xs text-muted-foreground">Loading…</p>
        ) : character ? (
          <PregnancyPanel character={character} onUpdated={() => { load(); onSaved?.(); }} />
        ) : (
          <p className="text-xs text-muted-foreground">This character could not be loaded.</p>
        )}
      </motion.div>
    </div>,
    document.body
  );
}