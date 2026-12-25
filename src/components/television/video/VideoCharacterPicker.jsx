import React, { useState } from "react";
import { Plus, X } from "lucide-react";
import { CHARACTER_ROLES } from "@/lib/televisionVideoCategories";

/**
 * VideoCharacterPicker — the established people a video concerns.
 *
 * It only ever stores a real character's own id and name. Associating someone with a video
 * says they appear in it; it creates no new character, changes no identity, and makes no claim
 * about their actual life. Several people can be attached, each with their own part in it.
 */
export default function VideoCharacterPicker({ characters = [], value = [], onChange }) {
  const [pendingId, setPendingId] = useState("");
  const [pendingRole, setPendingRole] = useState("appearing");

  const available = characters.filter((character) => !value.some((entry) => entry.character_id === character.id));

  const add = () => {
    const character = characters.find((c) => c.id === pendingId);
    if (!character) return;
    onChange([
      ...value,
      { character_id: character.id, character_name: character.name || character.display_name, role: pendingRole },
    ]);
    setPendingId("");
    setPendingRole("appearing");
  };

  const remove = (id) => onChange(value.filter((entry) => entry.character_id !== id));

  return (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold text-foreground">Corresponding characters</p>
      <p className="text-xs text-muted-foreground">
        Who actually appears in this video. Their own established identity is used — nothing is
        created and nothing about them changes.
      </p>

      {value.length > 0 && (
        <div className="space-y-1">
          {value.map((entry) => (
            <div key={entry.character_id} className="flex items-center gap-2 rounded-lg bg-secondary border border-border px-2 py-1.5">
              <span className="flex-1 min-w-0 truncate text-xs text-foreground">{entry.character_name}</span>
              <span className="text-xs text-muted-foreground">
                {CHARACTER_ROLES.find((r) => r.value === entry.role)?.label || "Appears in it"}
              </span>
              <button
                onClick={() => remove(entry.character_id)}
                aria-label={`Remove ${entry.character_name}`}
                className="p-1.5 min-h-11 min-w-11 flex items-center justify-center text-muted-foreground hover:text-destructive"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex gap-1.5">
        <select
          value={pendingId}
          onChange={(event) => setPendingId(event.target.value)}
          aria-label="Character to attach"
          className="flex-1 min-w-0 px-2.5 py-2 rounded-lg bg-secondary border border-border text-xs text-foreground focus:outline-none focus:border-primary"
        >
          <option value="">Add a character…</option>
          {available.map((character) => (
            <option key={character.id} value={character.id}>{character.name || character.display_name}</option>
          ))}
        </select>
        <select
          value={pendingRole}
          onChange={(event) => setPendingRole(event.target.value)}
          aria-label="Their part in the video"
          className="px-2.5 py-2 rounded-lg bg-secondary border border-border text-xs text-foreground focus:outline-none focus:border-primary"
        >
          {CHARACTER_ROLES.map((role) => (
            <option key={role.value} value={role.value}>{role.label}</option>
          ))}
        </select>
        <button
          onClick={add}
          disabled={!pendingId}
          aria-label="Attach this character"
          className="px-3 min-h-11 rounded-lg border border-primary/40 bg-primary/10 text-primary text-xs disabled:opacity-40"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}