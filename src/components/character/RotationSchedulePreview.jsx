import { useState } from "react";
import { Calendar, ChevronDown } from "lucide-react";
import {
  resolveGroupTodaySelection,
  OUTFIT_CATEGORIES,
  OUTFIT_GROUP_CATEGORIES as GROUP_CATEGORIES,
  OUTFIT_ROTATION_SECTIONS,
  categoryOrder,
} from "@/lib/outfitRotationEngine";

/**
 * RotationSchedulePreview
 *
 * Shows today's and tomorrow's scheduled outfit for each rotation SECTION:
 *   Home | Daily Wear | Gym / Workout | Swimming | Special Occasion | Employment | Formal
 *
 * One preview per section (not per outfit type). All outfits across the section's
 * types compete in a single pool. Section order is display order only — it is not
 * a clothing selection priority.
 *
 * Rules (permanent):
 *  - Purely based on rotation_number values — no weather, medical, or transitional modifiers
 *  - Manual overrides for today do NOT change tomorrow's sequence
 *  - "Tomorrow" = dayOfYear+1 (Eastern Time date) + characterId hash
 *  - Numbers are chronological within each outfit type, so a repeated number across
 *    different types is normal; only a duplicate inside the same type is a conflict
 *  - No numbered outfits → explains clearly
 *  - Rotation off → shows locked message
 */

const GROUPS = OUTFIT_ROTATION_SECTIONS;

/** Eastern Time "tomorrow" day-of-year, deterministic */
function getTomorrowDayOfYear() {
  const etNow = new Date(new Date().toLocaleString("en-US", { timeZone: "America/New_York" }));
  const etTomorrow = new Date(etNow);
  etTomorrow.setDate(etTomorrow.getDate() + 1);
  const start = new Date(etTomorrow.getFullYear(), 0, 0);
  return Math.floor((etTomorrow - start) / 86400000);
}

function idHash(characterId = '') {
  return characterId.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);
}

/**
 * Compute the scheduled outfit for a group for a given day-of-year.
 * Used for TOMORROW's preview only — pure rotation numbers, no overrides.
 * Today's selection is owned by resolveGroupTodaySelection in the rotation engine.
 * Returns: { state, outfit? }
 * States: 'scheduled' | 'no_outfits' | 'no_numbered' | 'conflict' | 'rotation_off'
 */
function getGroupPreview(groupKey, outfits, rotationEnabled, characterId, dayOfYear) {
  const catValues = GROUP_CATEGORIES[groupKey] || [];
  const pool = outfits.filter(o => catValues.includes(o.category));

  if (pool.length === 0) return { state: 'no_outfits' };

  if (!rotationEnabled) return { state: 'rotation_off' };

  // Numbers restart at #1 inside each outfit type, so order by type first, then by
  // that type's own number, and only a repeat inside the SAME type is a conflict.
  const numbered = pool
    .filter(o => o.rotation_number != null && o.rotation_number !== "")
    .sort((a, b) => (categoryOrder(a.category) - categoryOrder(b.category))
      || (Number(a.rotation_number) - Number(b.rotation_number)));

  if (numbered.length === 0) return { state: 'no_numbered', total: pool.length };

  // Check for duplicate rotation numbers within each outfit type
  const seen = new Set();
  let hasDuplicate = false;
  for (const o of numbered) {
    const key = `${o.category}#${Number(o.rotation_number)}`;
    if (seen.has(key)) { hasDuplicate = true; break; }
    seen.add(key);
  }
  if (hasDuplicate) return { state: 'conflict' };

  const hash = idHash(characterId);
  const idx = (dayOfYear + hash) % numbered.length;
  return { state: 'scheduled', outfit: numbered[idx] };
}

export default function RotationSchedulePreview({ character }) {
  // Display only: each rotation section collapses on its own so the closet items and the
  // outfit creation controls can be reached without scrolling through both lists.
  // Collapsing never touches the rotation system, the schedules or what anyone is wearing.
  const [todayOpen, setTodayOpen] = useState(false);
  const [tomorrowOpen, setTomorrowOpen] = useState(false);

  if (!character) return null;

  const closet = character.character_closet || [];
  const outfits = closet.filter(
    item => item.type === 'outfit' || (!item.type && item.outfit_id && !item.piece_id?.startsWith('piece_'))
  );
  const rotationEnabled = character.outfit_rotation_enabled !== false;
  const characterId = character.id || '';

  const tomorrowDayOfYear = getTomorrowDayOfYear();

  // Build today's group previews — consumes the single Today group-selection
  // calculation owned by the rotation engine (the same result Currently Wearing
  // consumes when Rotation is ON and automatic resolution applies).
  // All seven sections are always shown, in their established order.
  const todayPreviews = GROUPS.map(g => ({
    ...g,
    preview: resolveGroupTodaySelection(character, g.key) || { state: 'no_outfits' },
  }));

  // Build tomorrow's group previews — pure rotation only, overrides do not affect tomorrow
  const tomorrowPreviews = GROUPS.map(g => ({
    ...g,
    preview: getGroupPreview(g.key, outfits, rotationEnabled, characterId, tomorrowDayOfYear),
  }));

  if (outfits.length === 0) return null;

  return (
    <div className="bg-secondary/30 border border-border rounded-xl p-3 space-y-3">
      {/* Today's Rotation */}
      {todayPreviews.length > 0 && (
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => setTodayOpen(open => !open)}
            aria-expanded={todayOpen}
            className="flex items-center gap-2 w-full text-left"
          >
            <Calendar className="w-3.5 h-3.5 text-emerald-400" />
            <span className="text-[10px] font-semibold text-emerald-400 uppercase tracking-wider">
              Today's Rotation
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-emerald-400 ml-auto shrink-0 transition-transform ${todayOpen ? "rotate-180" : ""}`}
            />
          </button>
          {todayOpen && (
            <div className="space-y-1">
              {todayPreviews.map(({ key, emoji, preview }) => (
                <GroupPreviewRow key={`today-${key}`} groupName={key} emoji={emoji} preview={preview} variant="today" />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Divider */}
      {todayPreviews.length > 0 && tomorrowPreviews.length > 0 && (
        <div className="border-t border-border/50" />
      )}

      {/* Tomorrow's Rotation */}
      {tomorrowPreviews.length > 0 && (
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => setTomorrowOpen(open => !open)}
            aria-expanded={tomorrowOpen}
            className="flex items-center gap-2 w-full text-left"
          >
            <Calendar className="w-3.5 h-3.5 text-primary" />
            <span className="text-[10px] font-semibold text-foreground uppercase tracking-wider">
              Tomorrow's Rotation Schedule
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-primary ml-auto shrink-0 transition-transform ${tomorrowOpen ? "rotate-180" : ""}`}
            />
          </button>
          {tomorrowOpen && (
            <div className="space-y-1">
              {tomorrowPreviews.map(({ key, emoji, preview }) => (
                <GroupPreviewRow key={`tomorrow-${key}`} groupName={key} emoji={emoji} preview={preview} variant="tomorrow" />
              ))}
            </div>
          )}
        </div>
      )}

      <p className="text-[9px] text-muted-foreground/50 leading-relaxed pt-0.5">
        Based on rotation numbers only — weather, medical, and manual overrides do not affect this schedule.
      </p>
    </div>
  );
}

function GroupPreviewRow({ groupName, emoji, preview, variant = "tomorrow" }) {
  const isToday = variant === "today";

  if (preview.state === 'scheduled') {
    const o = preview.outfit;
    const catDef = OUTFIT_CATEGORIES.find(c => c.value === o?.category);
    return (
      <div className={`flex items-start gap-2 rounded-lg px-2.5 py-2 ${isToday ? 'bg-emerald-500/10 border border-emerald-500/20' : 'bg-card/60'}`}>
        <span className="text-xs mt-0.5 shrink-0">{catDef?.emoji || emoji}</span>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <p className={`text-[10px] shrink-0 ${isToday ? 'text-emerald-400' : 'text-muted-foreground'}`}>
              {isToday ? 'Today' : 'Next'} {groupName}:
            </p>
            <p className="text-xs font-semibold text-foreground truncate">{o?.label || '—'}</p>
            {preview.isOverride ? (
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full shrink-0 bg-amber-500/20 text-amber-400">
                Wear Today
              </span>
            ) : o?.rotation_number != null && o.rotation_number !== "" ? (
              <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full shrink-0 ${isToday ? 'bg-emerald-500/20 text-emerald-400' : 'bg-primary/15 text-primary'}`}>
                #{o.rotation_number}
              </span>
            ) : null}
          </div>
          {(() => {
            const components = [o?.top, o?.bottom, o?.shoes, o?.outerwear, o?.accessories]
              .filter(Boolean)
              .map(p => String(p).trim())
              .filter(p => p && !/^(n\/?a|none|-)$/i.test(p));
            const summary = components.length ? components.join(' · ') : (o?.full_description || '');
            return summary ? (
              <p className="text-[9px] text-muted-foreground/70 line-clamp-2 mt-0.5">{summary}</p>
            ) : null;
          })()}
          {catDef && (
            <p className="text-[9px] text-muted-foreground/50 mt-0.5">{catDef.label}</p>
          )}
        </div>
      </div>
    );
  }

  if (preview.state === 'no_numbered') {
    return (
      <div className={`flex items-center gap-2 px-2.5 py-2 rounded-lg ${isToday ? 'bg-emerald-500/5' : 'bg-secondary/50'}`}>
        <span className="text-xs shrink-0">{emoji}</span>
        <div>
          <p className="text-[10px] text-muted-foreground font-medium">{groupName}</p>
          <p className="text-[9px] text-muted-foreground/60">
            {preview.total} outfit{preview.total !== 1 ? 's' : ''} — no rotation numbers assigned
          </p>
        </div>
      </div>
    );
  }

  if (preview.state === 'conflict') {
    return (
      <div className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-amber-500/10 border border-amber-500/20">
        <span className="text-xs shrink-0">{emoji}</span>
        <div>
          <p className="text-[10px] text-amber-400 font-medium">{groupName}</p>
          <p className="text-[9px] text-amber-400/80">
            {isToday ? '⚠ Duplicate rotation numbers — resolve conflicts' : '⚠ Duplicate rotation numbers — resolve conflicts to see tomorrow\'s outfit'}
          </p>
        </div>
      </div>
    );
  }

  if (preview.state === 'no_outfits') {
    return (
      <div className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-secondary/40">
        <span className="text-xs shrink-0 opacity-60">{emoji}</span>
        <div>
          <p className="text-[10px] text-muted-foreground font-medium">{groupName}</p>
          <p className="text-[9px] text-muted-foreground/60">No outfits in this section yet</p>
        </div>
      </div>
    );
  }

  if (preview.state === 'rotation_off') {
    return (
      <div className={`flex items-center gap-2 px-2.5 py-2 rounded-lg ${isToday ? 'bg-emerald-500/5' : 'bg-secondary/50'}`}>
        <span className="text-xs shrink-0">{emoji}</span>
        <div>
          <p className="text-[10px] text-muted-foreground font-medium">{groupName}</p>
          <p className="text-[9px] text-muted-foreground/60">Rotation disabled — outfit locked to current selection</p>
        </div>
      </div>
    );
  }

  return null;
}