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
  const [uploadingCover, setUploadingCover] = useState(false);
  const [form, setForm] = useState({
    title: "", artist_name: "", url: "", genre: "", celebrity_character_id: "",
    songwriters: "", cover_image_url: "",
    subgenre: "", mood: "", vocal_style: "", instrumentation: "", musical_key: "",
    tempo_bpm: "", meaning_themes: "", lyrics: "",
  });

  const set = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));
  const uploading = isOfficial && mode === "upload";

  // Release artwork is seen by every listener, so it is stored as a public file and its link
  // is kept on the entry. Adding or replacing it never touches the recording.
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
        songwriters: form.songwriters,
        cover_image_url: form.cover_image_url,
        celebrity_character_id: form.celebrity_character_id || null,
        ...(uploading
          ? {
              audio_file_uri,
              audio_file_name: file?.name || null,
              duration_seconds,
              subgenre: form.subgenre,
              mood: form.mood,
              vocal_style: form.vocal_style,
              instrumentation: form.instrumentation,
              musical_key: form.musical_key,
              tempo_bpm: form.tempo_bpm,
              meaning_themes: form.meaning_themes,
              lyrics: form.lyrics,
            }
          : { url: form.url }),
      });
      if (response.data?.entry) {
        onAdded?.(response.data.entry);
        setForm({
          title: "", artist_name: "", url: "", genre: "", celebrity_character_id: "",
          songwriters: "", cover_image_url: "",
          subgenre: "", mood: "", vocal_style: "", instrumentation: "", musical_key: "",
          tempo_bpm: "", meaning_themes: "", lyrics: "",
        });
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

      {isOfficial && (
        <div className="space-y-1.5 border-t border-border pt-2">
          <input value={form.songwriters} onChange={set("songwriters")}
            placeholder="Songwriter(s) — as credited, one or several"
            className="w-full px-2.5 py-1.5 rounded-lg bg-secondary border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary" />
          <p className="text-[10px] text-muted-foreground">
            Written exactly as credited. A performer is never assumed to be the writer.
          </p>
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
      )}

      {uploading && (
        <div className="space-y-1.5 border-t border-border pt-2">
          <p className="text-[10px] font-semibold text-foreground">Song information</p>
          <p className="text-[10px] text-muted-foreground">
            Optional. This is what characters know about the song when they listen to or discuss it.
          </p>
          <input value={form.subgenre} onChange={set("subgenre")} placeholder="Subgenre"
            className="w-full px-2.5 py-1.5 rounded-lg bg-secondary border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary" />
          <input value={form.mood} onChange={set("mood")} placeholder="Mood — aching, defiant, euphoric"
            className="w-full px-2.5 py-1.5 rounded-lg bg-secondary border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary" />
          <input value={form.vocal_style} onChange={set("vocal_style")} placeholder="Vocal style"
            className="w-full px-2.5 py-1.5 rounded-lg bg-secondary border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary" />
          <input value={form.instrumentation} onChange={set("instrumentation")} placeholder="Instrumentation & production"
            className="w-full px-2.5 py-1.5 rounded-lg bg-secondary border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary" />
          <div className="grid grid-cols-2 gap-1.5">
            <input value={form.tempo_bpm} onChange={set("tempo_bpm")} inputMode="numeric" placeholder="BPM"
              className="w-full px-2.5 py-1.5 rounded-lg bg-secondary border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary" />
            <input value={form.musical_key} onChange={set("musical_key")} placeholder="Key"
              className="w-full px-2.5 py-1.5 rounded-lg bg-secondary border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary" />
          </div>
          <textarea value={form.meaning_themes} onChange={set("meaning_themes")} rows={2} placeholder="What the song is about and the themes it carries"
            className="w-full px-2.5 py-1.5 rounded-lg bg-secondary border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary" />
          <textarea value={form.lyrics} onChange={set("lyrics")} rows={4} placeholder="Lyrics, exactly as they are sung"
            className="w-full px-2.5 py-1.5 rounded-lg bg-secondary border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary" />
        </div>
      )}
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
        <Button size="sm" variant="ghost" className="rounded-lg"
          onClick={() => {
            // A closed form starts empty next time: nothing entered for one recording can
            // carry into the next one being added.
            setForm({
              title: "", artist_name: "", url: "", genre: "", celebrity_character_id: "",
              songwriters: "", cover_image_url: "",
              subgenre: "", mood: "", vocal_style: "", instrumentation: "", musical_key: "",
              tempo_bpm: "", meaning_themes: "", lyrics: "",
            });
            setFile(null);
            setMode("link");
            setOpen(false);
            setError(null);
          }}>
          Cancel
        </Button>
      </div>
    </div>
  );
}