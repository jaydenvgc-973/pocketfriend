import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X } from "lucide-react";
import { LIFE_NEEDS, getLifeNeedLabel } from "@/lib/lifeNeedsConstants";
import VacationRemaining from "@/components/character/VacationRemaining";

/**
 * LifeNeedsPopover — read-only in-page view of the current character's Life Needs.
 *
 * This is a UI-access addition only. It reads the exact same canonical Character
 * entity fields (hunger_value, energy_value, etc.) that CharacterNeedsPanel reads
 * on the Character Profile page. No separate values, no parallel state, no
 * calculations beyond the live-sleep-energy display override that CharacterNeedsPanel
 * also uses so the Energy bar matches exactly during sleep.
 *
 * Opening this does not navigate away from the conversation.
 */
export default function LifeNeedsPopover({ isOpen, onClose, character, showAvatar = false, vacationLocation = null }) {
  // Live sleep energy calculation — identical to CharacterNeedsPanel so the Energy
  // bar fills at the same rate while the character is sleeping.
  const isEligibleForLiveSleep = (
    character?.character_type === 'active_created_character' ||
    character?.character_type === 'npc_world_service' ||
    (!character?.character_type && character?.status === 'active')
  );
  const isSleeping = ['sleeping', 'napping'].includes(character?.resolved_presence_status || '');
  const liveEnergyOverride = (() => {
    if (!isEligibleForLiveSleep || !isSleeping || !character?.last_sleep_start) return null;
    const hoursSlept = (Date.now() - new Date(character.last_sleep_start).getTime()) / 3600000;
    if (hoursSlept <= 0) return null;
    const SLEEP_RECOVERY_PER_HOUR = 12;
    const baseEnergy = character.energy_value ?? 75;
    const calculated = Math.min(100, baseEnergy + SLEEP_RECOVERY_PER_HOUR * hoursSlept);
    return Math.max(baseEnergy, Math.round(calculated));
  })();

  // Re-render every 60s while sleeping so the energy bar ticks up live
  const [, setTickCount] = useState(0);
  useEffect(() => {
    if (!isSleeping || !character?.last_sleep_start) return;
    const interval = setInterval(() => setTickCount(n => n + 1), 60 * 1000);
    return () => clearInterval(interval);
  }, [isSleeping, character?.last_sleep_start]);

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-sm"
          />
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 30, stiffness: 300 }}
            className="fixed bottom-0 left-0 right-0 z-[61] max-h-[80vh] bg-card border-t border-border rounded-t-2xl shadow-xl flex flex-col overflow-hidden"
          >
            <div className="flex items-center justify-between p-5 pb-3 flex-shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                {showAvatar && character?.avatar_url && (
                  <img
                    src={character.avatar_url}
                    alt={character?.name || ''}
                    className="w-10 h-10 rounded-full object-cover border border-border flex-shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-foreground">Life Needs</h3>
                  <p className="text-xs text-muted-foreground truncate">{character?.name || ''}</p>
                </div>
              </div>
              <button
                onClick={onClose}
                className="p-1.5 text-muted-foreground hover:text-foreground rounded-lg transition-colors flex-shrink-0"
                aria-label="Close Life Needs"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-5 pb-5 overflow-y-auto space-y-2.5">
              {LIFE_NEEDS.map(({ label, key, emoji }) => {
                const rawValue = character?.[key] ?? null;
                const value = (key === 'energy_value' && liveEnergyOverride !== null) ? liveEnergyOverride : rawValue;
                const displayValue = value !== null ? Math.round(value) : null;
                const { text, color, bg } = displayValue !== null
                  ? getLifeNeedLabel(displayValue)
                  : { text: '…', color: 'text-muted-foreground', bg: 'bg-muted' };
                return (
                  <div key={key} className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-foreground min-w-16">{emoji} {label}</span>
                    <div className="flex-1 h-1.5 bg-secondary rounded-full overflow-hidden">
                      <div
                        className={`h-full ${bg} transition-all duration-700`}
                        style={{ width: displayValue !== null ? `${displayValue}%` : '0%' }}
                      />
                    </div>
                    <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${color} bg-opacity-20 min-w-fit`}>
                      {displayValue ?? '…'}
                    </span>
                  </div>
                );
              })}
              {/* Vacation Mode, the destination and the remaining time — only while this
                  character's Vacation Mode is actually on. The Life Needs above are untouched. */}
              {character?.vacation_mode === true && (
                <div className="pt-2 border-t border-border">
                  <p className="text-[11px] text-muted-foreground mb-1">
                    Vacation Mode — <span className="text-primary">on</span>
                  </p>
                  <VacationRemaining character={character} location={vacationLocation} showDestination />
                </div>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}