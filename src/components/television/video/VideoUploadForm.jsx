import React, { useState } from "react";
import { Loader2, Upload, Film, Check, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { base44 } from "@/api/base44Client";
import { extractVideoFrames } from "@/lib/videoFrameExtraction";
import { runVideoAnalysis } from "@/lib/televisionVideoAnalysis";
import { VIDEO_TYPES, isMusicVideo } from "@/lib/televisionVideoCategories";
import VideoCharacterPicker from "@/components/television/video/VideoCharacterPicker";

/**
 * VideoUploadForm — an administrator putting a real video on Digi TV.
 *
 * The video file itself is required: what plays on the channel is the file that was uploaded,
 * never a stand-in. Alongside it the administrator enters what only they know — the title, the
 * type, the song's credits and full lyrics for a music video, and their own description of what
 * the video shows. Everything typed here is stored exactly as typed and is never rewritten by
 * the analysis that runs afterwards.
 *
 * Before the video can be published, stills are taken from the file at points across its whole
 * length and its audio is transcribed, so the channel knows what is actually in it. A video
 * whose contents could not be examined is reported as such rather than published as understood.
 *
 * The same form edits an existing video. Replacing the file replaces everything learned from
 * the old one, because that analysis described a video that no longer plays; changing credits,
 * lyrics, title or description never triggers that.
 */
export default function VideoUploadForm({ video = null, characters = [], onSaved, onCancel }) {
  const editing = !!video;
  const [form, setForm] = useState({
    title: video?.title || "",
    video_type: video?.video_type || "music_video",
    description: video?.description || "",
    song_title: video?.song_title || "",
    performing_artist: video?.performing_artist || "",
    featured_artists: video?.featured_artists || "",
    songwriters: video?.songwriters || "",
    lyrics: video?.lyrics || "",
    thumbnail_url: video?.thumbnail_url || "",
  });
  const [cast, setCast] = useState(video?.characters || []);
  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [thumbnailFile, setThumbnailFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(null);
  const [error, setError] = useState(null);
  const [analysisResult, setAnalysisResult] = useState(null);

  const set = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));
  const music = isMusicVideo(form.video_type);

  const chooseFile = (chosen) => {
    if (!chosen) return;
    setFile(chosen);
    setAnalysisResult(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(URL.createObjectURL(chosen));
  };

  const submit = async (publish) => {
    if (!form.title.trim()) { setError("A title is required."); return; }
    if (!editing && !file) { setError("Choose a video file to upload."); return; }

    setBusy(true);
    setError(null);
    setAnalysisResult(null);

    try {
      let video_file_uri;
      let duration_seconds;
      let analysis_frames;
      let uploadedFrames = [];

      if (file) {
        setStep("Reading the video…");
        const extracted = await extractVideoFrames(file, (done, total) => {
          setStep(`Taking stills from the video… (${done} of ${total})`);
        });
        duration_seconds = extracted.duration;

        setStep("Uploading the video…");
        const uploadedVideo = await base44.integrations.Core.UploadPrivateFile({ file });
        video_file_uri = uploadedVideo?.file_uri || null;
        if (!video_file_uri) throw new Error("The video could not be uploaded.");

        setStep("Uploading the stills…");
        for (let index = 0; index < extracted.frames.length; index += 1) {
          const frame = extracted.frames[index];
          const uploaded = await base44.integrations.Core.UploadPrivateFile({ file: frame.file });
          if (uploaded?.file_uri) uploadedFrames.push({ t: frame.t, file_uri: uploaded.file_uri });
        }
        analysis_frames = uploadedFrames;
      }

      let thumbnail_url = form.thumbnail_url;
      if (thumbnailFile) {
        setStep("Uploading the cover image…");
        const uploadedThumb = await base44.integrations.Core.UploadPublicFile({ file: thumbnailFile });
        thumbnail_url = uploadedThumb?.file_url || thumbnail_url;
      }

      const payload = {
        title: form.title,
        video_type: form.video_type,
        description: form.description,
        song_title: music ? form.song_title : "",
        performing_artist: music ? form.performing_artist : "",
        featured_artists: music ? form.featured_artists : "",
        songwriters: music ? form.songwriters : "",
        lyrics: music ? form.lyrics : "",
        characters: cast,
        thumbnail_url,
      };

      let saved;
      if (editing) {
        const response = await base44.functions.invoke("manageTelevisionVideo", {
          action: "update",
          id: video.id,
          ...payload,
          ...(file ? { video_file_uri, video_file_name: file.name, mime_type: file.type, duration_seconds, analysis_frames } : {}),
        });
        saved = response.data?.video;
        if (!saved) throw new Error(response.data?.error || "That video could not be saved.");
        if (publish) {
          const published = await base44.functions.invoke("manageTelevisionVideo", { action: "publish", id: video.id });
          saved = published.data?.video || saved;
        }
      } else {
        const response = await base44.functions.invoke("manageTelevisionVideo", {
          action: "add",
          ...payload,
          video_file_uri,
          video_file_name: file?.name || null,
          mime_type: file?.type || null,
          duration_seconds,
          analysis_frames,
          is_published: false,
        });
        saved = response.data?.video;
        if (!saved) throw new Error(response.data?.error || "That video could not be saved.");
      }

      // A new or replaced file has to be examined before the video can be claimed as
      // understood. Credits and lyrics are already stored and are not the source of this.
      const needsAnalysis = !!file;
      if (needsAnalysis) {
        const result = await runVideoAnalysis(saved.id, uploadedFrames, setStep);
        setAnalysisResult(result);
        if (!result.ok) {
          throw new Error("The video was saved, but its contents could not be examined, so it has not been published.");
        }
        if (publish && !saved.is_published) {
          setStep("Publishing…");
          await base44.functions.invoke("manageTelevisionVideo", { action: "publish", id: saved.id });
        }
      } else if (publish && !saved.is_published) {
        await base44.functions.invoke("manageTelevisionVideo", { action: "publish", id: saved.id });
      }

      setStep(null);
      setBusy(false);
      onSaved?.();
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || "That video could not be saved.");
      setStep(null);
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-3 space-y-3">
      <div className="flex items-center gap-1.5">
        <Film className="w-4 h-4 text-primary" />
        <p className="text-sm font-semibold text-foreground">{editing ? "Edit video" : "Upload a video to Digi TV"}</p>
      </div>

      <div className="space-y-1">
        <label className="text-xs font-semibold text-foreground" htmlFor="tv-video-title">Title</label>
        <input id="tv-video-title" value={form.title} onChange={set("title")} placeholder="Title"
          className="w-full px-2.5 py-2 rounded-lg bg-secondary border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary" />
      </div>

      <div className="space-y-1">
        <label className="text-xs font-semibold text-foreground" htmlFor="tv-video-type">Video type</label>
        <select id="tv-video-type" value={form.video_type} onChange={set("video_type")}
          className="w-full px-2.5 py-2 rounded-lg bg-secondary border border-border text-sm text-foreground focus:outline-none focus:border-primary">
          {VIDEO_TYPES.map((type) => (
            <option key={type.value} value={type.value}>{type.label}</option>
          ))}
        </select>
        <p className="text-xs text-muted-foreground">
          {music ? "Music videos are placed in Entertainment." : "The type decides which Digi TV category it appears in."}
        </p>
      </div>

      <div className="space-y-1">
        <label className="text-xs font-semibold text-foreground" htmlFor="tv-video-file">
          {editing ? "Replace the video file (optional)" : "Video file"}
        </label>
        <input id="tv-video-file" type="file" accept="video/mp4,video/webm,video/quicktime,video/*"
          onChange={(event) => chooseFile(event.target.files?.[0] || null)}
          className="w-full text-xs text-muted-foreground file:mr-2 file:rounded-md file:border-0 file:bg-secondary file:px-2.5 file:py-1.5 file:text-xs file:text-foreground" />
        <p className="text-xs text-muted-foreground">
          {file ? `${file.name} — plays inside Digi TV.` : (editing ? "Leave empty to keep the current file." : "MP4 or WebM, played inside the app.")}
        </p>
        {previewUrl && (
          <video src={previewUrl} controls playsInline className="w-full rounded-lg bg-black max-h-56" />
        )}
      </div>

      {music && (
        <div className="space-y-1.5 border-t border-border pt-2">
          <p className="text-xs font-semibold text-foreground">The song</p>
          <input value={form.song_title} onChange={set("song_title")} placeholder="Song title"
            className="w-full px-2.5 py-2 rounded-lg bg-secondary border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary" />
          <input value={form.performing_artist} onChange={set("performing_artist")} placeholder="Performing artist"
            className="w-full px-2.5 py-2 rounded-lg bg-secondary border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary" />
          <input value={form.featured_artists} onChange={set("featured_artists")} placeholder="Featured artists"
            className="w-full px-2.5 py-2 rounded-lg bg-secondary border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary" />
          <input value={form.songwriters} onChange={set("songwriters")} placeholder="Songwriter(s) — as credited, one or several"
            className="w-full px-2.5 py-2 rounded-lg bg-secondary border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary" />
          <p className="text-xs text-muted-foreground">
            Written exactly as credited, including writers with no character record. A performer is
            never assumed to be the writer.
          </p>
          <textarea value={form.lyrics} onChange={set("lyrics")} rows={6}
            placeholder="Lyrics, exactly as they are sung — verses, choruses and bridges keep their line breaks"
            className="w-full px-2.5 py-2 rounded-lg bg-secondary border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary" />
        </div>
      )}

      <div className="space-y-1">
        <label className="text-xs font-semibold text-foreground" htmlFor="tv-video-description">Video description</label>
        <textarea id="tv-video-description" value={form.description} onChange={set("description")} rows={4}
          placeholder="What happens in the video — the setting, the actions, the visual storytelling, anything worth understanding"
          className="w-full px-2.5 py-2 rounded-lg bg-secondary border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary" />
        <p className="text-xs text-muted-foreground">
          This is your own description of the video. It is kept exactly as written, and the
          analysis of the video never replaces it.
        </p>
      </div>

      <div className="space-y-1">
        <p className="text-xs font-semibold text-foreground">Thumbnail or cover image</p>
        <div className="flex items-center gap-2">
          {form.thumbnail_url && (
            <img src={form.thumbnail_url} alt="" className="w-14 h-14 rounded-lg object-cover border border-border" />
          )}
          <input type="file" accept="image/*" onChange={(event) => setThumbnailFile(event.target.files?.[0] || null)}
            className="flex-1 text-xs text-muted-foreground file:mr-2 file:rounded-md file:border-0 file:bg-secondary file:px-2.5 file:py-1.5 file:text-xs file:text-foreground" />
        </div>
      </div>

      <VideoCharacterPicker characters={characters} value={cast} onChange={setCast} />

      {step && (
        <p className="flex items-center gap-1.5 text-xs text-primary">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> {step}
        </p>
      )}

      {analysisResult?.ok && (
        <p className="flex items-center gap-1.5 text-xs text-emerald-400">
          <Check className="w-3.5 h-3.5" /> {analysisResult.segments} moments of the video were examined.
        </p>
      )}

      {error && (
        <p className="flex items-start gap-1.5 text-xs text-destructive">
          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" /> {error}
        </p>
      )}

      <div className="flex gap-2">
        <Button size="sm" className="flex-1 rounded-lg" onClick={() => submit(false)} disabled={busy}>
          {busy ? <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Working…</> : "Save"}
        </Button>
        <Button size="sm" variant="outline" className="flex-1 rounded-lg" onClick={() => submit(true)} disabled={busy}>
          {busy ? "…" : <><Upload className="w-3.5 h-3.5 mr-1.5" /> Save &amp; publish</>}
        </Button>
        {onCancel && (
          <Button size="sm" variant="ghost" className="rounded-lg" onClick={onCancel} disabled={busy}>Cancel</Button>
        )}
      </div>
    </div>
  );
}