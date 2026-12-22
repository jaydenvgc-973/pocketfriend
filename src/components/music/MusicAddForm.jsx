import React, { useState } from "react";
import { Loader2, Plus, Link2, Music2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { base44 } from "@/api/base44Client";

/** Reads an audio file's own length, so the catalog can show it. */
function readDuration(file) {
  return new Promise((resolve) => {
    try {
      const url = URL.createObjectURL(file);
      const audio = new Audio();
      audio.preload = "metadata";
      audio.onloadedmetadata = () => {
        const seconds = Math.round(audio.duration) || null;
        URL.revokeObjectURL(url);
        resolve(seconds);
      };
      audio.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
      audio.src = url;
    } catch (_) {
      resolve(null);
    }
  });
}

/**
 * MusicAddForm — adds one entry to the catalog.
 *
 * The same form serves the official catalog and personal music: the only difference is the
 * availability the entry is given, which the server enforces. The official catalog also
 * accepts an uploaded MP3, stored privately (stored privately) and played by DiGi Radio
 * itself; every other account keeps adding music links. A song may be attached to an
 * established in-world character, in which case it becomes part of that character's catalog.
 */
export default function MusicAddForm({ isOfficial = false, characters = [], onAdded }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState("link");
  const [file, setFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [form, setForm] = useState({ title: "", artist_name: "", url: "", genre: "", celebrity_character_id: "" });

  const set = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));
  const uploading = isOfficial && mode === "upload";

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      let audio_file_uri = null;
      let duration_seconds = null;
      if (uploading) {
        if (!file) throw new Error("Choose an MP3 file first.");
        duration_seconds = await readDuration(file);
        const uploaded = await base44.integrations.Core.UploadPrivateFile({ file });
        audio_file_uri = uploaded?.file_uri || null;
        if (!audio_file_uri) throw new Error("The file could not be uploaded.");
      }

      const response = await base44.functions.invoke("manageMusicCatalog", {
        action: "add",
        is_official: isOfficial,
        title: form.title,
        artist_name: form.artist_name,
        genre: form.genre,
        celebrity_character_id: form.celebrity_character_id || null,
        ...(uploading
          ? { audio_file_uri, audio_file_name: file?.name || null, duration_seconds }
          : { url: form.url }),
      });
      if (response.data?.entry) {
        onAdded?.(response.data.entry);
        setForm({ title: "", artist_name: "", url: "", genre: "", celebrity_character_id: "" });
        setFile(null);
        setMode("link");
        setOpen(false);
      } else {
        setError(response.data?.error || "That entry could not be added.");
      }
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || "That entry could not be added.");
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

      {isOfficial && (
        <div className="flex gap-1.5">
          <button onClick={() => setMode("link")}
            className={`flex-1 px-2 py-1 rounded-lg text-[11px] border ${mode === "link" ? "bg-primary/15 border-primary text-foreground" : "bg-secondary border-border text-muted-foreground"}`}>
            <Link2 className="w-3 h-3 inline mr-1" /> Music link
          </button>
          <button onClick={() => setMode("upload")}
            className={`flex-1 px-2 py-1 rounded-lg text-[11px] border ${mode === "upload" ? "bg-primary/15 border-primary text-foreground" : "bg-secondary border-border text-muted-foreground"}`}>
            <Upload className="w-3 h-3 inline mr-1" /> Upload MP3
          </button>
        </div>
      )}

      <input value={form.title} onChange={set("title")} placeholder="Song title"
        className="w-full px-2.5 py-1.5 rounded-lg bg-secondary border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary" />
      <input value={form.artist_name} onChange={set("artist_name")} placeholder="Artist"
        className="w-full px-2.5 py-1.5 rounded-lg bg-secondary border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary" />

      {uploading ? (
        <div className="space-y-1">
          <input type="file" accept="audio/mpeg,audio/mp3,.mp3" onChange={(event) => setFile(event.target.files?.[0] || null)}
            className="w-full text-[11px] text-muted-foreground file:mr-2 file:rounded-md file:border-0 file:bg-secondary file:px-2 file:py-1 file:text-[11px] file:text-foreground" />
          <p className="text-[10px] text-muted-foreground">
            {file ? `${file.name} — plays directly in DiGi Radio.` : "MP3 file, played by the radio inside the app."}
          </p>
        </div>
      ) : (
        <div className="relative">
          <Link2 className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-2" />
          <input value={form.url} onChange={set("url")} placeholder="Spotify, YouTube or SoundCloud link"
            className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-secondary border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary" />
        </div>
      )}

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
        <Button size="sm" className="flex-1 rounded-lg" onClick={submit}
          disabled={saving || !form.title.trim() || (uploading ? !file : !form.url.trim())}>
          {saving ? <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Saving…</> : "Add"}
        </Button>
        <Button size="sm" variant="ghost" className="rounded-lg" onClick={() => { setOpen(false); setError(null); }}>
          Cancel
        </Button>
      </div>
    </div>
  );
}