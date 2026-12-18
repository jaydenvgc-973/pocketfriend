import React, { useState } from "react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";
import { Check, Trash2 } from "lucide-react";
import { RELATIONSHIP_TYPES, RELATIONSHIP_CATEGORIES } from "@/lib/relationshipTypeDefinitions";

/**
 * RelationshipDesignationPicker
 *
 * The complete relationship designation options, in one place: every established category
 * (social, romantic, employment and structural, mentorship, interpersonal, conflict,
 * familial, educational including Classmate) with every individual type inside it.
 *
 * It edits THIS character's own relationship record only. A designation is not an emotion:
 * no reciprocal emotional values are ever forced, and an established created character is
 * never converted into an NPC by appearing here.
 *
 * Social Pull is attraction_level — interpersonal pull. Romantic interest is its own value
 * (romantic_level) and is not the same thing.
 */
const REL_LEVELS = [
  { key: "friendship_level", label: "Friendship", color: "text-emerald-400" },
  { key: "trust_level", label: "Trust", color: "text-sky-400" },
  { key: "respect_level", label: "Respect", color: "text-blue-400" },
  { key: "attraction_level", label: "Social Pull", color: "text-orange-400" },
  { key: "romantic_level", label: "Romantic", color: "text-pink-400" },
  { key: "chosen_family_level", label: "Chosen Family", color: "text-purple-400" },
  { key: "tension_level", label: "Tension", color: "text-amber-400" },
];

export default function RelationshipDesignationPicker({ character, relationship, onSaved, onClose }) {
  const [rel, setRel] = useState(relationship);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  const sameEntry = (r) => (relationship.related_character_id
    ? r.related_character_id === relationship.related_character_id
    : r.person_name === relationship.person_name);

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      const rels = (character.fictional_relationships || []).map((r) => (
        sameEntry(r) ? { ...r, ...rel, updated_at: new Date().toISOString() } : r
      ));
      await base44.entities.Character.update(character.id, { fictional_relationships: rels });
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
      onSaved?.();
    } catch (err) {
      setError(err?.message || "This relationship could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    setSaving(true);
    setError("");
    try {
      const rels = (character.fictional_relationships || []).filter((r) => !sameEntry(r));
      await base44.entities.Character.update(character.id, { fictional_relationships: rels });
      onSaved?.();
      onClose?.();
    } catch (err) {
      setError(err?.message || "This relationship could not be removed.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-2 rounded-xl border border-border bg-card p-3 space-y-3">
      <div className="space-y-3">
        {Object.entries(RELATIONSHIP_CATEGORIES).filter(([, def]) => def).map(([category, categoryDef]) => {
          const typesInCat = Object.entries(RELATIONSHIP_TYPES).filter(([, def]) => def.category === category);
          if (typesInCat.length === 0) return null;
          return (
            <div key={category} className="space-y-1.5">
              <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">{categoryDef.label}</p>
              <div className="flex flex-wrap gap-1.5">
                {typesInCat.map(([key, type]) => (
                  <button
                    key={key}
                    type="button"
                    title={type.description}
                    onClick={() => setRel((p) => ({ ...p, relationship_type: key }))}
                    className={`px-2.5 py-1 rounded-full text-[11px] border transition-colors ${
                      rel.relationship_type === key
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-background border-border text-muted-foreground hover:border-primary/40"
                    }`}
                  >
                    {type.label}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <div className="space-y-2 pt-2 border-t border-border">
        {REL_LEVELS.map(({ key, label, color }) => (
          <div key={key} className="space-y-1">
            <div className="flex justify-between">
              <span className={`text-xs font-medium ${color}`}>{label}</span>
              <span className="text-xs text-muted-foreground">{rel[key] ?? 0}</span>
            </div>
            <Slider
              min={0}
              max={100}
              step={1}
              value={[rel[key] ?? 0]}
              onValueChange={([v]) => setRel((p) => ({ ...p, [key]: v }))}
            />
          </div>
        ))}
      </div>

      <div>
        <label className="text-xs text-muted-foreground">Relationship note (optional)</label>
        <Textarea
          value={rel.description || ""}
          onChange={(e) => setRel((p) => ({ ...p, description: e.target.value }))}
          placeholder="How they know each other, history, current status..."
          className="rounded-xl min-h-[60px] text-sm resize-none mt-1"
        />
      </div>

      {error && <p className="text-[11px] text-destructive">{error}</p>}

      <div className="flex gap-2">
        <Button onClick={save} disabled={saving} className="flex-1 h-9 rounded-xl gap-1.5">
          {saved ? <><Check className="w-3.5 h-3.5" /> Saved</> : saving ? "Saving..." : "Save Relationship"}
        </Button>
        <Button variant="outline" onClick={remove} disabled={saving} className="h-9 rounded-xl px-3 text-destructive">
          <Trash2 className="w-3.5 h-3.5" />
        </Button>
      </div>
    </div>
  );
}