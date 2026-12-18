import React, { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { PARTNER_STATUSES, RELATIONSHIP_STATUS_OPTIONS } from "@/lib/relationshipStatus";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/**
 * RelationshipStatusEditor — the owner's own control for their character's standing.
 *
 * It changes the status and, through the existing records, the applicable tie with the people
 * chosen. It never reaches another account's character, and it never touches the relationship
 * meters, memories or unrelated connections.
 */
export default function RelationshipStatusEditor({ character, status, associated, candidates, onClose }) {
  const queryClient = useQueryClient();
  const [draftStatus, setDraftStatus] = useState(status);
  const [draftIds, setDraftIds] = useState(() => (associated || []).map((tie) => tie.characterId).filter(Boolean));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const needsPartner = PARTNER_STATUSES.has(draftStatus);
  const ending = PARTNER_STATUSES.has(status) && !needsPartner && (associated || []).length > 0;

  const toggle = (id) => setDraftIds((prev) => (prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id]));

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      await base44.functions.invoke("setCharacterRelationshipStatus", {
        character_id: character.id,
        status: draftStatus,
        // Single and Single Dating need no one. Divorced / Separated keeps the people the ended
        // relationship concerned, so the history is never left unattributed.
        associated_character_ids: needsPartner || draftStatus === "divorced_separated" ? draftIds : [],
      });
      queryClient.invalidateQueries({ queryKey: ["characterRelationshipStatus", character.id] });
      queryClient.invalidateQueries({ queryKey: ["character", character.id] });
      queryClient.invalidateQueries({ queryKey: ["characters"] });
      onClose();
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || "The Relationship Status could not be changed.");
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(next) => { if (!next && !saving) onClose(); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Relationship Status</DialogTitle>
          <DialogDescription>
            This is their overall romantic standing. Their individual relationships, feelings and history stay exactly as they are.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <Select value={draftStatus} onValueChange={setDraftStatus}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RELATIONSHIP_STATUS_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          {needsPartner && (
            <div className="space-y-1.5">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Who is this with?</p>
              {candidates.length === 0 ? (
                <p className="text-xs text-muted-foreground italic">
                  No one in their world yet. Add the person in People In Their World or Family first.
                </p>
              ) : (
                <div className="max-h-48 overflow-y-auto space-y-1 pr-1">
                  {candidates.map((person) => {
                    const selected = draftIds.includes(person.id);
                    return (
                      <button
                        key={person.id}
                        type="button"
                        onClick={() => toggle(person.id)}
                        className={`w-full flex items-center gap-2 rounded-xl px-2 py-1.5 text-left transition-colors border ${selected ? "bg-primary/15 border-primary/40" : "bg-secondary/60 border-transparent hover:bg-secondary"}`}
                      >
                        {person.avatarUrl ? (
                          <img src={person.avatarUrl} alt={person.name} className="w-6 h-6 rounded-full object-cover flex-shrink-0" />
                        ) : (
                          <span className="w-6 h-6 rounded-full bg-primary/20 text-primary text-[10px] font-semibold flex items-center justify-center flex-shrink-0">
                            {person.name.charAt(0).toUpperCase()}
                          </span>
                        )}
                        <span className="text-xs text-foreground font-medium truncate">{person.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {ending && (
            <p className="text-[11px] text-amber-400/90 leading-relaxed">
              This ends the current relationship. The connection stays on their record with its history — nothing is deleted.
            </p>
          )}

          {error && <p className="text-[11px] text-destructive">{error}</p>}
        </div>

        <DialogFooter>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={save} disabled={saving}>
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}