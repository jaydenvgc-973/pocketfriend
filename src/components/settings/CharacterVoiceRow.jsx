import React, { useState } from "react";
import { base44 } from "@/api/base44Client";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Check, Volume2 } from "lucide-react";
import CharacterAvatar from "@/components/chat/CharacterAvatar";
import VoiceSettings from "@/components/character/VoiceSettings";
import { Button } from "@/components/ui/button";

/**
 * CharacterVoiceRow — one character's nickname and voice, collapsed to a single row.
 *
 * Each row owns its own draft, so opening or editing one character can never change another
 * character's voice or nickname. Nothing is written until that character's own Save.
 */
export default function CharacterVoiceRow({ character, nicknamePlaceholder }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    voice_enabled: character.voice_enabled || false,
    voice_name: character.voice_name || "",
    voice_style_note: character.voice_style_note || "",
  });

  const dirty =
    form.voice_enabled !== (character.voice_enabled || false) ||
    form.voice_name !== (character.voice_name || "") ||
    form.voice_style_note !== (character.voice_style_note || "");

  const saveNickname = (value) => {
    const val = value.trim();
    if (val === (character.nickname_for_user || "")) return;
    base44.entities.Character
      .update(character.id, { nickname_for_user: val || null })
      .then(() => queryClient.invalidateQueries({ queryKey: ["characters", character.owner_email] }));
  };

  const saveVoice = async () => {
    setSaving(true);
    try {
      await base44.entities.Character.update(character.id, {
        voice_enabled: form.voice_enabled,
        voice_name: form.voice_name,
        voice_style_note: form.voice_style_note,
      });
      queryClient.invalidateQueries({ queryKey: ["characters", character.owner_email] });
    } finally {
      setSaving(false);
    }
  };

  const summary = character.voice_enabled
    ? `${character.voice_name || "Voice on"}${character.voice_style_note ? " · styled" : ""}`
    : "Voice off";

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        className="w-full flex items-center gap-2.5 px-3.5 py-3 min-h-[56px] text-left hover:bg-secondary/30 transition-colors"
      >
        <CharacterAvatar character={character} size="sm" />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-foreground truncate">{character.name}</p>
          <p className="text-xs text-muted-foreground truncate flex items-center gap-1">
            <Volume2 className="w-3 h-3 flex-shrink-0" />
            {summary}
            {character.nickname_for_user ? ` · “${character.nickname_for_user}”` : ""}
          </p>
        </div>
        <ChevronDown className={`w-4 h-4 text-muted-foreground flex-shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="px-3.5 pb-4 space-y-3">
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-widest">Nickname</p>
            <input
              type="text"
              placeholder={nicknamePlaceholder || "nickname..."}
              defaultValue={character.nickname_for_user || ""}
              onBlur={(e) => saveNickname(e.target.value)}
              className="w-full h-11 px-3 rounded-xl bg-secondary border border-border text-foreground text-sm placeholder:text-muted-foreground outline-none focus:ring-1 focus:ring-primary/50"
            />
          </div>

          <VoiceSettings
            data={form}
            onUpdate={(field, value) => setForm(prev => ({ ...prev, [field]: value }))}
            hasApiKey={true}
            character={character}
          />

          {dirty && (
            <Button onClick={saveVoice} disabled={saving} size="sm" className="w-full gap-1 rounded-xl h-9">
              {saving ? "Saving..." : <><Check className="w-3 h-3" /> Save</>}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}