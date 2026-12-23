import React, { useState } from "react";
import { Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { base44 } from "@/api/base44Client";

const TEXT_FIELDS = [
  { key: "subgenre", label: "Genre / subgenre", placeholder: "neo-soul, drill, synth-pop" },
  { key: "mood", label: "Mood", placeholder: "aching, defiant, euphoric, reflective" },
  { key: "vocal_style", label: "Vocal style", placeholder: "breathy alto, rasped, spoken-word" },
  { key: "instrumentation", label: "Instrumentation & production", placeholder: "warm Rhodes, live drums, tape hiss" },
  { key: "musical_key", label: "Musical key", placeholder: "C minor" },
];

const inputClass =
  "w-full px-2.5 py-1.5 rounded-lg bg-secondary border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary";

/**
 * MusicEntryEditor — corrects a catalog entry after it was added.
 *
 * Every field is optional and nothing has to be filled in for the song to play. What is
 * saved here is what characters go on to know about the song.
 */
export default function MusicEntryEditor({ entry, characters = [], onSaved, onCancel }) {
  const [saving, setSaving] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [error, setError] = useState(null);
  const [form, setForm] = useState({
    title: entry.title || "",
    artist_name: entry.artist_name || "",
    songwriters: entry.songwriters || "",
    cover_image_url: entry.cover_image_url || "",
    // The connected character is identity, not a name: it is the authoritative character id
    // the recording belongs to, and it is kept even when the artist name differs from it.
    artist_character_id: entry.artist_character_id || "",
    genre: entry.genre || "",
    subgenre: entry.subgenre || "",
    lyrics: entry.lyrics || "",
    meaning_themes: entry.meaning_themes || "",
    mood: entry.mood || "",
    vocal_style: entry.vocal_style || "",
    instrumentation: entry.instrumentation || "",
    tempo_bpm: entry.tempo_bpm ?? "",
    musical_key: entry.musical_key || "",
    duration_seconds: entry.duration_seconds ?? "",
  });

  // What this entry actually holds right now. Saving sends only the fields the administrator
  // actually changed, so a field that was never touched can never be written by accident —
  // which is what let one recording's information end up on another.
  const original = {
    title: entry.title || "",
    artist_name: entry.artist_name || "",
    songwriters: entry.songwriters || "",
    cover_image_url: entry.cover_image_url || "",
    artist_character_id: entry.artist_character_id || "",
    genre: entry.genre || "",
    subgenre: entry.subgenre || "",
    lyrics: entry.lyrics || "",
    meaning_themes: entry.meaning_themes || "",
    mood: entry.mood || "",
    vocal_style: entry.vocal_style || "",
    instrumentation: entry.instrumentation || "",
    tempo_bpm: entry.tempo_bpm ?? "",
    musical_key: entry.musical_key || "",
    duration_seconds: entry.duration_seconds ?? "",
  };

  const set = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));

  // Cover artwork is a release image every listener sees, so it is stored as a public file and
  // its link is kept on the entry. Replacing it never touches the recording.
  const uploadCover = async (file) => {
    if (!file) return;
    setUploadingCover(true);
    setError(null);
    try {
      const uploaded = await base44.integrations.Core.UploadPublicFile({ file });
      if (uploaded?.file_url) setForm((current) => ({ ...current, cover_image_url: uploaded.file_url }));
      else setError("That cover image could not be uploaded.");
    } catch (_) {
      setError("That cover image could not be uploaded.");
    }
    setUploadingCover(false);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      // Only this entry's own id is ever sent, and only what was actually changed on it.
      const changed = {};
      for (const field of Object.keys(form)) {
        if (String(form[field] ?? "") !== String(original[field] ?? "")) changed[field] = form[field];
      }
      const payload = { action: "update", id: entry.id, ...changed };
      // The connected character travels under the field the catalog already stores, and only
      // when the administrator changed it. The recording's own MP3 association is never sent:
      // editing song information never touches the file or its original filename.
      if (changed.artist_character_id !== undefined) payload.celebrity_character_id = changed.artist_character_id;
      delete payload.artist_character_id;
      if (changed.tempo_bpm !== undefined) payload.tempo_bpm = changed.tempo_bpm === "" ? null : Number(changed.tempo_bpm);
      if (changed.duration_seconds !== undefined) payload.duration_seconds = changed.duration_seconds === "" ? null : Number(changed.duration_seconds);

      const response = await base44.functions.invoke("manageMusicCatalog", payload);
      if (response.data?.entry) onSaved?.(response.data.entry);
      else setError(response.data?.error || "That entry could not be saved.");
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || "That entry could not be saved.");
    }
    setSaving(false);
  };

  return (
    <div className="rounded-xl border border-primary/40 bg-card p-3 space-y-2">
      <p className="text-xs font-semibold text-foreground">Song information</p>
      <p className="text-[10px] text-muted-foreground">
        This is what characters know about the song. Nothing here is required for it to play.
      </p>

      <input value={form.title} onChange={set("title")} placeholder="Song title" className={inputClass} />
      <input value={form.artist_name} onChange={set("artist_name")} placeholder="Artist name (professional recording name)" className={inputClass} />

      {/* ── CONNECTED CHARACTER ───────────────────────────────────────────────
          Separate from the artist name: this is the established character the recording
          belongs to, by their own id. A performer may release under a stage name that is
          nothing like their established name, so the two are edited independently. */}
      <div className="rounded-lg border border-border bg-secondary/40 p-2 space-y-1.5">
        <p className="text-[10px] font-semibold text-foreground">Connected Character</p>
        {(() => {
          const connected = characters.find((c) => c.id === form.artist_character_id) || null;
          if (!form.artist_character_id) {
            return <p className="text-[10px] text-muted-foreground">No character connected — this recording is not part of anyone's professional catalog.</p>;
          }
          return (
            <div className="flex items-center gap-2">
              {connected?.avatar_url && (
                <img src={connected.avatar_url} alt="" className="w-8 h-8 rounded-full object-cover border border-border" />
              )}
              <div className="min-w-0">
                <p className="text-[11px] text-foreground truncate">{connected?.name || "Connected character"}</p>
                <p className="text-[10px] text-muted-foreground truncate">
                  {connected ? "Established character" : "Saved association — this character is not in the current list"}
                </p>
              </div>
            </div>
          );
        })()}
        <select value={form.artist_character_id} onChange={set("artist_character_id")}
          className={inputClass}>
          <option value="">Not connected to a character</option>
          {characters.map((character) => (
            <option key={character.id} value={character.id}>{character.name}</option>
          ))}
        </select>
        <p className="text-[10px] text-muted-foreground">
          Changing this does not change the artist name, and the artist name never changes this.
        </p>
      </div>

      {/* ── UPLOADED MP3 ──────────────────────────────────────────────────────
          Which recording this entry actually plays, shown by its original filename so an
          administrator can tell two songs by the same artist apart. Identification only: the
          private storage address and any playback link are never shown here. */}
      {entry.audio_file_name && (
        <div className="rounded-lg border border-border bg-secondary/40 p-2 space-y-0.5">
          <p className="text-[10px] font-semibold text-foreground">Uploaded MP3</p>
          <p className="text-[11px] text-foreground break-all">{entry.audio_file_name}</p>
          <p className="text-[10px] text-muted-foreground">The recording this entry plays. Saved edits never change it.</p>
        </div>
      )}

      <input value={form.songwriters} onChange={set("songwriters")}
        placeholder="Songwriter(s) — as credited, one or several" className={inputClass} />

      <div className="space-y-1">
        <p className="text-[10px] font-semibold text-foreground">Album / Single Cover</p>
        <div className="flex items-center gap-2">
          {form.cover_image_url && (
            <img src={form.cover_image_url} alt="" className="w-12 h-12 rounded-lg object-cover border border-border" />
          )}
          <input type="file" accept="image/*" disabled={uploadingCover}
            onChange={(event) => uploadCover(event.target.files?.[0] || null)}
            className="flex-1 text-[11px] text-muted-foreground file:mr-2 file:rounded-md file:border-0 file:bg-secondary file:px-2 file:py-1 file:text-[11px] file:text-foreground" />
        </div>
        {uploadingCover && <p className="text-[10px] text-muted-foreground">Uploading the cover…</p>}
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <input value={form.genre} onChange={set("genre")} placeholder="Genre" className={inputClass} />
        <input value={form.subgenre} onChange={set("subgenre")} placeholder="Subgenre" className={inputClass} />
      </div>
      {TEXT_FIELDS.filter((f) => f.key !== "subgenre").map((field) => (
        <input key={field.key} value={form[field.key]} onChange={set(field.key)}
          placeholder={`${field.label} — ${field.placeholder}`} className={inputClass} />
      ))}
      <div className="grid grid-cols-2 gap-1.5">
        <input value={form.tempo_bpm} onChange={set("tempo_bpm")} inputMode="numeric" placeholder="BPM" className={inputClass} />
        <input value={form.duration_seconds} onChange={set("duration_seconds")} inputMode="numeric" placeholder="Seconds" className={inputClass} />
      </div>
      <textarea value={form.meaning_themes} onChange={set("meaning_themes")} rows={2}
        placeholder="What the song is about and the themes it carries" className={inputClass} />
      <textarea value={form.lyrics} onChange={set("lyrics")} rows={4}
        placeholder="Lyrics, exactly as they are sung" className={inputClass} />

      {error && <p className="text-[11px] text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button size="sm" className="flex-1 rounded-lg" onClick={save} disabled={saving || !form.title.trim()}>
          {saving ? <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Saving…</> : <><Save className="w-3.5 h-3.5 mr-1.5" /> Save</>}
        </Button>
        <Button size="sm" variant="ghost" className="rounded-lg" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}