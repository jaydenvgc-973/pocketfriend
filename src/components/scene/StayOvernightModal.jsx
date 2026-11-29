import React, { useState } from "react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";

/**
 * Stay Overnight — an explicit designation that a visiting character may sleep at the
 * exact dwelling being visited instead of being sent home.
 *
 * It uses only the existing stay-lock fields on Character. It is not a housing change:
 * the character's own residence, housing classification and usual sleeping zone are
 * untouched, and no new field, entity or assignment is created.
 *
 * The designation ends when the intended overnight sleep completes, when the user
 * cancels it here, or when the scene's own departure handling releases the lock.
 */
export default function StayOvernightModal({ location, activeUnit, candidates, onClose }) {
  const dwellingLabel = activeUnit
    ? `${activeUnit.unit_name || "Dwelling"} · ${location?.name || ""}`
    : location?.name || "this place";

  // The exact dwelling is carried in the reason, so a stay at one apartment is never
  // mistaken for a stay at the building or the world around it.
  const reason = activeUnit?.unit_id ? `overnight_stay|unit:${activeUnit.unit_id}` : "overnight_stay";

  const alreadyHere = (person) =>
    person?.presence_stay_lock === true &&
    String(person.presence_stay_lock_reason || "").startsWith("overnight_stay") &&
    person.presence_stay_lock_location_id === location?.id;

  const [selectedIds, setSelectedIds] = useState(
    () => new Set((candidates || []).filter(alreadyHere).map((p) => p.id))
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const toggle = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const now = new Date().toISOString();
      for (const person of candidates || []) {
        const wanted = selectedIds.has(person.id);
        const held = alreadyHere(person);
        if (wanted && !held) {
          await base44.entities.Character.update(person.id, {
            presence_stay_lock: true,
            presence_stay_lock_location_id: location.id,
            presence_stay_lock_set_at: now,
            presence_stay_lock_reason: reason,
            presence_stay_lock_authority: "user_scene_overnight_stay",
            presence_stay_lock_created_by: "user",
            presence_stay_lock_release_condition: "sleep_complete",
          });
        } else if (!wanted && held) {
          // Cancelled — the designation is released and the character follows the
          // existing automatic return-home behavior again.
          await base44.entities.Character.update(person.id, {
            presence_stay_lock: false,
            presence_stay_lock_location_id: null,
            presence_stay_lock_reason: null,
            presence_stay_lock_authority: null,
            presence_stay_lock_set_at: null,
            presence_stay_lock_created_by: null,
            presence_stay_lock_release_condition: null,
          });
        }
      }
      onClose?.();
    } catch (e) {
      setError(e?.message || "Could not update the overnight stay.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => !saving && onClose?.()}>
      <div className="w-full sm:max-w-md bg-card border border-border rounded-t-2xl sm:rounded-2xl p-4 space-y-3" onClick={(e) => e.stopPropagation()}>
        <div>
          <h3 className="text-sm font-bold text-foreground">Stay Overnight</h3>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Who may sleep here at {dwellingLabel} tonight? Their own home stays theirs — this only allows tonight.
          </p>
        </div>

        <div className="max-h-64 overflow-y-auto space-y-1.5">
          {(candidates || []).length === 0 && (
            <p className="text-xs text-muted-foreground py-3 text-center">No one else is here to stay.</p>
          )}
          {(candidates || []).map((person) => {
            const checked = selectedIds.has(person.id);
            return (
              <button
                key={person.id}
                onClick={() => toggle(person.id)}
                className={`w-full flex items-center gap-2 p-2 rounded-xl border text-left transition-colors ${checked ? "border-primary bg-primary/10" : "border-border bg-secondary/50"}`}
              >
                <span className={`w-4 h-4 rounded border flex items-center justify-center text-[10px] ${checked ? "bg-primary border-primary text-primary-foreground" : "border-border"}`}>
                  {checked ? "✓" : ""}
                </span>
                <span className="text-sm text-foreground flex-1 truncate">{person.name}</span>
                {alreadyHere(person) && <span className="text-[10px] text-primary">staying</span>}
              </button>
            );
          })}
        </div>

        {error && <p className="text-[11px] text-destructive">{error}</p>}

        <div className="flex gap-2">
          <Button variant="outline" className="flex-1" onClick={() => !saving && onClose?.()} disabled={saving}>Cancel</Button>
          <Button className="flex-1" onClick={save} disabled={saving}>
            {saving ? "Saving…" : "Confirm"}
          </Button>
        </div>
      </div>
    </div>
  );
}