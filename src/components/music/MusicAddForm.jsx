import React, { useState } from "react";
import { Loader2, Plus, Link2, Music2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { base44 } from "@/api/base44Client";

/**
 * MusicAddForm — adds one entry to the catalog.
 *
 * The same form serves the official catalog and personal music: the only difference is the
 * availability the entry is given, which the server enforces. A song may be attached to an
 * established in-world character, in which case it becomes part of that character's catalog.
 */
export default function MusicAddForm({ isOfficial = false, characters = [], onAdded }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [form, setForm] = useState({ title: "", artist_name: "", url: "", genre: "", celebrity_character_id: "" });

  const set = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const response = await base44.functions.invoke("manageMusicCatalog", {
        action: "add",
        is_official: isOfficial,
        title: form.title,
        artist_name: form.artist_name,
        url: form.url,
        genre: form.genre,
        celebrity_character_id: form.celebrity_character_id || null,
      });
      if (response.data?.entry) {
        onAdded?.(response.data.entry);
        setForm({ title: "", artist_name: "", url: "", genre: "", celebrity_character_id: "" });
        setOpen(false);
      } else {
        setError(response.data?.error || "That entry could not be added.");
      }
    } catch (err) {
      setError(err?.response?.data?.error || "That entry could not be added.");
    }
    setSaving(false);
  };

  if (!open) {
    return (
      <Button variant="outline" size="sm" className="w-full rounded-xl" onClick={() => setOpen(true)}>
        <Plus className="w-3.5 h-3.5 mr-1.5" /> {isOfficial ? "Add to the official catalog" : "Add music to my account"}
      </Button>
    );
  }

  return (
    <div className="rounded-xl border border-border bg-card p-3 space-y-2">
      <div className="flex items-center gap-1.5">
        <Music2 className="w-3.5 h-3.5 text-primary" />
        <p className="text-xs font-semibold text-foreground">
          {isOfficial ? "Official catalog entry" : "Personal entry"}
        </p>
      </div>
      <input value={form.title} onChange={set("title")} placeholder="Song title"
        className="w-full px-2.5 py-1.5 rounded-lg bg-secondary border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary" />
      <input value={form.artist_name} onChange={set("artist_name")} placeholder="Artist"
        className="w-full px-2.5 py-1.5 rounded-lg bg-secondary border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary" />
      <div className="relative">
        <Link2 className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-2" />
        <input value={form.url} onChange={set("url")} placeholder="Spotify, YouTube or SoundCloud link"
          className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-secondary border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary" />
      </div>
      <input value={form.genre} onChange={set("genre")} placeholder="Genre (optional)"
        className="w-full px-2.5 py-1.5 rounded-lg bg-secondary border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary" />
      {characters.length > 0 && (
        <select value={form.celebrity_character_id} onChange={set("celebrity_character_id")}
          className="w-full px-2.5 py-1.5 rounded-lg bg-secondary border border-border text-xs text-foreground focus:outline-none focus:border-primary">
          <option value="">Not attached to a character</option>
          {characters.map((character) => (
            <option key={character.id} value={character.id}>{character.name}</option>
          ))}
        </select>
      )}
      {error && <p className="text-[11px] text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button size="sm" className="flex-1 rounded-lg" onClick={submit} disabled={saving || !form.title.trim() || !form.url.trim()}>
          {saving ? <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Saving…</> : "Add"}
        </Button>
        <Button size="sm" variant="ghost" className="rounded-lg" onClick={() => { setOpen(false); setError(null); }}>
          Cancel
        </Button>
      </div>
    </div>
  );
}